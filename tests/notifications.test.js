import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {deliverNextNotification} from '../server/notifications.js';

test('private outbox is transactional, deduplicated, disabled by default and never backfills history',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;
      create table profiles(id uuid primary key,name text,email text,phone text);
      create table listings(id uuid primary key,owner_id uuid,title text,address text);
      create table inquiries(id uuid primary key,listing_id uuid,student_id uuid,student_name text,reply text);
      create table inquiry_messages(id uuid primary key,inquiry_id uuid,sender_id uuid);
      create table leases(id uuid primary key,student_id uuid,landlord_id uuid,listing_id uuid,room text,monthly_rent numeric,start_date date,end_date date,due_day int);
      create table charges(id uuid primary key,lease_id uuid,month text,amount numeric,due_date date);
      create table payments(id uuid primary key,charge_id uuid,method text,amount numeric,paid_on date,reference text);`);
    const migration=fs.readFileSync('supabase/migrations/013-email-notifications.sql','utf8');
    await db.exec(migration);
    const owner='10000000-0000-4000-8000-000000000001',student='10000000-0000-4000-8000-000000000002',home='20000000-0000-4000-8000-000000000001',lease='30000000-0000-4000-8000-000000000001',charge='40000000-0000-4000-8000-000000000001';
    await db.query('insert into profiles values($1,$2,$3,$4),($5,$6,$7,$8)',[owner,'Owner','owner@example.test','123',student,'Student','student@example.test','']);
    await db.query('insert into listings values($1,$2,$3,$4)',[home,owner,'Home','Street']);
    await db.query('insert into leases values($1,$2,$3,$4,$5,3000,current_date,current_date+365,5)',[lease,student,owner,home,'Room 1']);
    assert.equal((await db.query('select * from haya_private.email_outbox')).rows.length,0);
    await db.exec('update haya_private.notification_settings set enabled=true');
    await db.query("insert into inquiries values(gen_random_uuid(),$1,$2,'Student','')",[home,student]);
    assert.equal((await db.query('select * from haya_private.email_outbox')).rows[0].recipient_id,owner);
    await db.query('insert into charges values($1,$2,$3,3000,current_date+5)',[charge,lease,'2026-12']);
    assert.equal((await db.query('select * from haya_private.email_outbox')).rows.length,3);
    await db.exec('begin');
    await db.query("insert into payments values(gen_random_uuid(),$1,'Xendit test',3000,current_date,'reference')",[charge]);
    assert.match((await db.query("select subject from haya_private.email_outbox where kind='payments'")).rows[0].subject,/TEST PAYMENT/);
    await db.exec('rollback');
    assert.equal((await db.query("select * from haya_private.email_outbox where kind='payments'")).rows.length,0);
    await db.exec(migration);
    assert.equal((await db.query('select * from haya_private.email_outbox')).rows.length,3);
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select * from haya_private.email_outbox'));
    await db.exec('reset role');
  }finally{await db.close();}
});

test('delivery skips paid reminders and sample emails; ambiguous failures do not auto resend',async()=>{
  async function run({email='tenant@gmail.com',balance=100,fail=false,kind='upcoming'}={}){
    let sent=0,final;
    const pool={query:async(sql,args)=>{
      if(sql.startsWith('update haya_private.email_outbox set status=\'sending\''))return {rows:[{id:'event',recipient_id:'tenant',kind,charge_id:'charge',body:'Home',subject:'Rent notice'}]};
      if(sql.includes('select email'))return {rows:[{email}]};
      if(sql.includes('greatest'))return {rows:[{balance,month:'2026-12',due_date:'2099-01-01'}]};
      final=args;return {rows:[]};
    }};
    await deliverNextNotification({pool,origin:'https://haya.example',send:async message=>{sent++;assert.equal(message.to,email);if(fail)throw Error('timeout');return {id:'gmail-message'};}});
    return {sent,status:final[1]};
  }
  assert.deepEqual(await run({balance:0}),{sent:0,status:'skipped'});
  assert.deepEqual(await run({email:'student@example.test'}),{sent:0,status:'skipped'});
  assert.deepEqual(await run(),{sent:1,status:'sent'});
  assert.deepEqual(await run({fail:true}),{sent:1,status:'uncertain'});
});
