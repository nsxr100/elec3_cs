// Dedicated TEST Supabase project only. No admin key is used by the normal application.
import 'dotenv/config';
import pg from 'pg';
import {LocalStore} from '../server/store.js';
import {seedPresentation,PASSWORD} from './seed-local.js';
const url=process.env.SUPABASE_URL,secret=process.env.SUPABASE_SEED_SECRET;
if(process.env.SEED_CONFIRM!=='DEDICATED_TEST_PROJECT' || !url?.startsWith('https://') || !secret || !process.env.DATABASE_URL) throw new Error('Set SEED_CONFIRM=DEDICATED_TEST_PROJECT, SUPABASE_URL, SUPABASE_SEED_SECRET and DATABASE_URL in your local environment. Never commit them.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const store=new LocalStore();await seedPresentation(store);
async function auth(path,body){const res=await fetch(url+'/auth/v1/admin/'+path,{method:body?'POST':'GET',headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});if(!res.ok)throw new Error('Supabase admin seed request failed; inspect your dedicated test project.');return res.json();}
try {
  const existing=[];for(let page=1;;page++){const data=await auth('users?page='+page+'&per_page=100');existing.push(...data.users);if(data.users.length<100)break;}
  const remap=new Map();
  for(const profile of store.data.profiles){
    let user=existing.find(u=>u.email===profile.email);
    if(!user){const result=await auth('users',{email:profile.email,password:PASSWORD,email_confirm:true,user_metadata:{name:profile.name,role:profile.role}});user=result.user || result;}
    remap.set(profile.id,user.id);
  }
  const db=await pool.connect();
  try {
    await db.query('begin');
    for(const profile of store.data.profiles) await db.query('insert into profiles(id,name,email,role) values($1,$2,$3,$4) on conflict(id) do nothing',[remap.get(profile.id),profile.name,profile.email,profile.role]);
    for(const table of ['listings','leases','charges','payments','inquiries','favorites','checkouts']) for(const source of store.data[table]){
      const row={...source};for(const key of ['owner_id','landlord_id','student_id','user_id'])if(row[key])row[key]=remap.get(row[key]) || row[key];
      if(table==='checkouts'){row.provider='hitpay-sandbox';delete row.provider_id;}
      const columns=Object.keys(row);await db.query(`insert into ${table}(${columns.join(',')}) values(${columns.map((_,i)=>'$'+(i+1)).join(',')}) on conflict(id) do nothing`,Object.values(row));
    }
    await db.query('commit');console.log('Seeded dedicated test project. 20 users per role; 20+ rows per main table. Existing account passwords were not changed.');
  }catch(error){await db.query('rollback');throw error;}finally{db.release();}
} finally {await pool.end();}
