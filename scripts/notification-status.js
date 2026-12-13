import 'dotenv/config';
import fs from 'node:fs/promises';
import pg from 'pg';
const action=process.argv[2]||'status';
if(!['status','enable','disable'].includes(action))throw Error('Use notification-status.js [status|enable|disable].');
const db=new pg.Client({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSLROOTCERT?{ca:await fs.readFile(process.env.PGSSLROOTCERT,'utf8'),rejectUnauthorized:true}:undefined,connectionTimeoutMillis:15000});
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required.');
await db.connect();
try {
  if(action!=='status')await db.query('update haya_private.notification_settings set enabled=$1 where id=true',[action==='enable']);
  console.log('Notification capture:',(await db.query('select enabled from haya_private.notification_settings where id=true')).rows[0]?.enabled?'enabled':'disabled');
  console.log('Outbox counts:',JSON.stringify((await db.query('select status,count(*)::int as count from haya_private.email_outbox group by status')).rows));
}finally{await db.end();}
