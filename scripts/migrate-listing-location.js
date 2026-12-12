import 'dotenv/config';
import fs from 'node:fs/promises';
import pg from 'pg';
if(!process.env.DATABASE_URL||!process.env.PGSSLROOTCERT)throw Error('DATABASE_URL and PGSSLROOTCERT are required.');
const client=new pg.Client({connectionString:process.env.DATABASE_URL,ssl:{ca:await fs.readFile(process.env.PGSSLROOTCERT,'utf8'),rejectUnauthorized:true},connectionTimeoutMillis:15000});
await client.connect();
try {
  await client.query('begin');
  const existing=await client.query("select 1 from information_schema.columns where table_schema='public' and table_name='listings' and column_name='location'");
  if(!existing.rowCount)await client.query(await fs.readFile(new URL('../supabase/migrations/012-structured-listing-location.sql',import.meta.url),'utf8'));
  await client.query('commit');
  console.log('Listing location migration ready; existing listings preserved.');
}catch(error){await client.query('rollback');throw error;}finally{await client.end();}
