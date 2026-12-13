import 'dotenv/config';
import fs from 'node:fs/promises';
import pg from 'pg';
if(!process.env.DATABASE_URL||!process.env.PGSSLROOTCERT)throw Error('DATABASE_URL and PGSSLROOTCERT are required.');
const db=new pg.Client({connectionString:process.env.DATABASE_URL,ssl:{ca:await fs.readFile(process.env.PGSSLROOTCERT,'utf8'),rejectUnauthorized:true},connectionTimeoutMillis:15000});
await db.connect();
try {
  await db.query('begin');
  await db.query(await fs.readFile(new URL('../supabase/migrations/013-email-notifications.sql',import.meta.url),'utf8'));
  await db.query('commit');console.log('Notification outbox ready. Existing enable/disable setting preserved. No historical emails queued.');
}catch(error){await db.query('rollback');throw error;}finally{await db.end();}
