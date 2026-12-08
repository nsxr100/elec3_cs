import {test} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {createXendit} from '../server/xendit.js';
import {createApp} from '../server/app.js';
import {LocalStore} from '../server/store.js';
import {LocalPaymentLedger,reconcilePriorCheckout} from '../server/payments.js';
import {DEMO_STUDENT} from '../server/seed.js';

test('provider switch releases only a verified expired checkout; rejects active or mismatched attempts',async()=>{
  const store=new LocalStore(),user={id:DEMO_STUDENT};
  const prior=new LocalPaymentLedger(store,{simulated:false,provider:'hitpay-sandbox'});
  const charge=store.data.charges.find(c=>store.data.leases.find(l=>l.id===c.lease_id).student_id===user.id&&!store.data.payments.some(p=>p.charge_id===c.id));
  const row=await prior.reserve(user,charge.id);await prior.update(row.id,{provider_id:'previous-request',status:'ACTIVE'});row.provider_id='previous-request';
  const ledger=new LocalPaymentLedger(store,{simulated:false,provider:'xendit-test'});
  const confirmation={reference_id:row.id,payment_session_id:row.provider_id,currency:'PHP',amount:row.amount,session_type:'PAY',status:'ACTIVE'};
  await assert.rejects(reconcilePriorCheckout(ledger,row,{get:async()=>confirmation}));
  await assert.rejects(reconcilePriorCheckout(ledger,row,{get:async()=>({...confirmation,status:'EXPIRED',amount:1})}));
  assert.equal((await ledger.get(row.id)).status,'ACTIVE');
  await reconcilePriorCheckout(ledger,row,{get:async()=>({...confirmation,status:'EXPIRED'})});
  const next=await ledger.reserve(user,charge.id);assert.equal(next.provider,'xendit-test');assert.notEqual(next.id,row.id);
  assert.equal(store.data.payments.filter(p=>p.charge_id===charge.id).length,0);
});

test('Xendit adapter rejects live keys, uses PHP test sessions and safe checkout URLs',async()=>{
  assert.throws(()=>createXendit({key:'xnd_production_fake',origin:'https://haya.example.test'}));
  assert.throws(()=>createXendit({key:'xnd_development_fake',origin:'http://localhost:3001'}));
  let body;
  const provider=createXendit({key:'xnd_development_fake',origin:'https://haya.example.test',fetcher:async(url,options)=>{body=JSON.parse(options.body);assert.equal(url,'https://api.xendit.co/sessions');return {ok:true,json:async()=>({payment_session_id:'ps-test',payment_link_url:'https://checkout-staging.xendit.co/sessions/ps-test'})};}});
  assert.equal((await provider.create({id:'local-ref',amount:3500})).status,'ACTIVE');assert.equal(body.currency,'PHP');assert.equal(body.amount,3500);assert.equal(body.reference_id,'local-ref');
  await assert.rejects(createXendit({key:'xnd_development_fake',origin:'https://haya.example.test',fetcher:async()=>({ok:true,json:async()=>({payment_session_id:'ps-test',payment_link_url:'https://checkout.xendit.co/live'})})}).create({id:'ref',amount:3500}));
});
test('Xendit local mode verifies webhook and provider status, settles once and isolates other providers',async()=>{
  const old=process.env.XENDIT_WEBHOOK_TOKEN;process.env.XENDIT_WEBHOOK_TOKEN='test-token';
  try{
    const store=new LocalStore();let row,reads=0;
    const provider={create:async r=>{row=r;return {provider_id:'ps-local-test',checkout_url:'https://checkout-staging.xendit.co/sessions/ps-local-test',status:'ACTIVE'};},get:async()=>{reads++;return {reference_id:row.id,payment_session_id:'ps-local-test',currency:'PHP',amount:row.amount,session_type:'PAY',status:'COMPLETED',payment_id:'py-local-test'};}};
    const app=createApp({allowDemoLogin:true,store,paymentMode:'xendit-test',paymentProvider:()=>provider}),agent=request.agent(app);
    await agent.post('/api/auth/demo').send({role:'student'}).expect(200);
    const charge=(await agent.get('/api/rent')).body.charges.find(c=>c.balance>0);
    const checkout=(await agent.post('/api/checkouts').send({charge_id:charge.id}).expect(201)).body;assert.equal(checkout.provider,'xendit-test');
    const event={event:'payment_session.completed',data:{reference_id:checkout.id,payment_session_id:'ps-local-test'}};
    await request(app).post('/api/webhooks/xendit').send(event).expect(401);assert.equal(reads,0);
    const count=(await store.all('payments')).length;
    for(const reference_id of ['test-reference','11111111-1111-4111-8111-111111111111']){
      const result=await request(app).post('/api/webhooks/xendit').set('x-callback-token','test-token').send({...event,data:{...event.data,reference_id}}).expect(200);
      assert.equal(result.body.ignored,true);
    }
    assert.equal(reads,0);assert.equal((await store.all('payments')).length,count);
    for(let i=0;i<2;i++)await request(app).post('/api/webhooks/xendit').set('x-callback-token','test-token').send(event).expect(200);
    const payments=(await store.all('payments')).filter(p=>p.reference==='py-local-test');assert.equal(payments.length,1);assert.equal(payments[0].method,'Xendit test');assert.equal(payments[0].simulated,false);
    await request(app).post('/api/webhooks/hitpay').send({}).expect(404);
    await agent.post('/api/checkouts/'+checkout.id+'/simulate').send({outcome:'COMPLETED'}).expect(404);
  }finally{if(old===undefined)delete process.env.XENDIT_WEBHOOK_TOKEN;else process.env.XENDIT_WEBHOOK_TOKEN=old;}
});
