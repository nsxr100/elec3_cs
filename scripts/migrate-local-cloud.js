// One-time, explicitly requested local-data migration. Secrets stay on this PC.
import 'dotenv/config';
import fs from 'node:fs';
import {randomBytes,createHash} from 'node:crypto';
import pg from 'pg';

const source=JSON.parse(fs.readFileSync('data/demo.json','utf8'));
const overridesPath='data/cloud-import-email-overrides.json';
const emailOverrides=fs.existsSync(overridesPath)?JSON.parse(fs.readFileSync(overridesPath,'utf8')):{};
for(const profile of source.profiles){
  const replacement=emailOverrides[profile.email.toLowerCase()];
  if(replacement){
    const original=profile.email;
    profile.email=replacement;
    for(const lease of source.leases)if(lease.student_id===profile.id&&lease.tenant_email.toLowerCase()===original.toLowerCase())lease.tenant_email=replacement;
  }
}
if(new Set(source.profiles.map(p=>p.email.toLowerCase())).size!==source.profiles.length)throw Error('Email mapping creates duplicate local accounts.');
const tables=['listings','leases','charges','payments','inquiries','favorites','checkouts'];
const apply=process.argv.includes('--apply');
const secret=process.env.SUPABASE_SEED_SECRET;
const origin=process.env.SUPABASE_URL;
if(!origin||!process.env.DATABASE_URL||!process.env.PGSSLROOTCERT)throw Error('Project URL, database connection and trusted CA are required.');
if(source.checkouts.some(row=>['CREATING','ACTIVE'].includes(row.status)))throw Error('Reconcile local pending checkouts before migration.');
console.log(JSON.stringify({apply,sourceCounts:Object.fromEntries(['profiles',...tables].map(t=>[t,source[t].length]))}));
if(!apply)process.exit(0);
if(!secret)throw Error('SUPABASE_SEED_SECRET is required locally for Auth account creation.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:{ca:fs.readFileSync(process.env.PGSSLROOTCERT,'utf8'),rejectUnauthorized:true},max:1,connectionTimeoutMillis:15000});
const credentialsPath='data/cloud-import-credentials.json';
const credentials=fs.existsSync(credentialsPath)?JSON.parse(fs.readFileSync(credentialsPath,'utf8')):{project:origin,accounts:[]};
if(credentials.project!==origin)throw Error('Credential file belongs to a different project.');
const saveCredentials=()=>fs.writeFileSync(credentialsPath,JSON.stringify(credentials,null,2));
async function admin(path,body){
  const response=await fetch(origin+'/auth/v1/admin/'+path,{method:body?'POST':'GET',headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error(`Supabase Auth administrative request failed (HTTP ${response.status}); no credentials printed.`);
  return response.json();
}
try{
  // Validate admin access and account roles before creating anything.
  const users=[];
  for(let page=1;;page++){const result=await admin(`users?page=${page}&per_page=100`);users.push(...result.users);if(result.users.length<100)break;}
  const profiles=(await pool.query('select * from public.profiles')).rows;
  for(const profile of source.profiles){
    const existing=profiles.find(p=>p.email.toLowerCase()===profile.email.toLowerCase());
    if(existing&&existing.role!==profile.role)throw Error('An existing cloud account has a conflicting role; migration stopped.');
  }
  const backupPath=`data/cloud-before-import-${Date.now()}.json`;
  const backup={project:origin,profiles};
  for(const table of tables)backup[table]=(await pool.query(`select * from public.${table}`)).rows;
  fs.writeFileSync(backupPath,JSON.stringify(backup,null,2));
  const remap=new Map();
  for(const profile of source.profiles){
    let user=users.find(u=>u.email?.toLowerCase()===profile.email.toLowerCase());
    if(!user){
      let entry=credentials.accounts.find(a=>a.localId===profile.id);
      if(!entry){entry={localId:profile.id,email:profile.email,name:profile.name,role:profile.role,password:randomBytes(24).toString('base64url')+'!aA1'};credentials.accounts.push(entry);saveCredentials();}
      const result=await admin('users',{email:profile.email,password:entry.password,email_confirm:true,user_metadata:{name:profile.name,role:profile.role}});
      user=result.user||result;users.push(user);entry.cloudId=user.id;saveCredentials();
    }
    remap.set(profile.id,user.id);
  }
  const client=await pool.connect();
  const counts={};
  try{
    await client.query('begin');
    await client.query('set local lock_timeout = \'10s\'');
    // Preserve the local simulation marker instead of relabelling test evidence.
    await client.query('alter table public.payments add column if not exists simulated boolean not null default false');
    for(const p of source.profiles){
      await client.query('insert into public.profiles(id,name,email,role) values($1,$2,$3,$4) on conflict(id) do nothing',[remap.get(p.id),p.name,p.email,p.role]);
      const actual=(await client.query('select email,role from public.profiles where id=$1',[remap.get(p.id)])).rows[0];
      if(actual.email.toLowerCase()!==p.email.toLowerCase()||actual.role!==p.role)throw Error('Cloud profile ownership mismatch.');
    }
    for(const table of tables){
      let inserted=0;
      const allowed=new Set((await client.query('select column_name from information_schema.columns where table_schema=\'public\' and table_name=$1',[table])).rows.map(r=>r.column_name));
      for(const sourceRow of source[table]){
        const row={...sourceRow};
        for(const key of ['owner_id','landlord_id','student_id','user_id'])if(row[key]){if(!remap.has(row[key]))throw Error('Missing account mapping.');row[key]=remap.get(row[key]);}
        const keys=Object.keys(row);
        if(keys.some(k=>!allowed.has(k)))throw Error(`Unrecognized source column in ${table}; import stopped.`);
        const existing=(await client.query(`select * from public.${table} where id=$1`,[row.id])).rows[0];
        if(existing){
          // Never overwrite cloud records, especially payments or ownership.
          for(const key of ['owner_id','landlord_id','student_id','user_id','listing_id','lease_id','charge_id','reference','provider_id','payment_reference']){
            if(row[key]!=null&&existing[key]!==row[key])throw Error(`Existing ${table} record conflicts with source.`);
          }
          if(row.amount!=null&&Number(existing.amount)!==Number(row.amount))throw Error('Existing amount conflicts with source.');
          continue;
        }
        await client.query(`insert into public.${table}(${keys.map(k=>'"'+k+'"').join(',')}) values(${keys.map((_,i)=>'$'+(i+1)).join(',')})`,Object.values(row));inserted++;
      }
      counts[table]={inserted,totalLocal:source[table].length};
    }
    await client.query('commit');
  }catch(error){await client.query('rollback');throw error;}finally{client.release();}
  const report={project:origin,completedAt:new Date().toISOString(),sourceHash:createHash('sha256').update(fs.readFileSync('data/demo.json')).digest('hex'),accountMappings:Object.fromEntries(remap),counts,backupPath,credentialsPath};
  fs.writeFileSync('data/cloud-import-report.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify({success:true,counts,backupPath,credentialsPath}));
}catch(error){console.error(error.message);process.exitCode=1;}finally{await pool.end();}
