import {test, mock} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {createApp} from '../server/app.js';
import {LocalStore} from '../server/store.js';
import {LocalPaymentLedger,verifyWebhook,validateConfirmation,createXendit} from '../server/payments.js';
import {createGeography} from '../server/geography.js';
import {DEMO_STUDENT} from '../server/seed.js';

test('local study accounts store hashes, enforce uniqueness and authenticate safely',async()=>{
  const store=new LocalStore(),app=createApp({store}),agent=request.agent(app);
  const data={name:'Study User',email:'study@example.test',password:'study-password',role:'student'};
  const response=await agent.post('/api/auth/register').send(data).expect(201);
  assert.equal(response.body.password_hash,undefined);
  assert.notEqual((await store.all('profiles')).find(p=>p.email===data.email).password_hash,data.password);
  await agent.post('/api/auth/register').send(data).expect(409);
  await agent.post('/api/auth/logout').send({});
  await agent.post('/api/auth/login').send({email:data.email,password:'wrong'}).expect(401);
  await agent.post('/api/auth/login').send({email:data.email,password:data.password}).expect(200);
  assert.equal((await agent.get('/api/me')).body.password_hash,undefined);
});

test('checkout pays only server balance, reuses pending sessions and rejects foreign charges',async()=>{
  const store=new LocalStore(),app=createApp({store}),student=request.agent(app),landlord=request.agent(app);
  await student.post('/api/auth/demo').send({role:'student'});
  await landlord.post('/api/auth/demo').send({role:'landlord'});
  const charge=(await student.get('/api/rent')).body.charges.find(c=>c.balance>0);
  const {body:checkout}=await student.post('/api/checkouts').send({charge_id:charge.id,amount:1}).expect(201);
  assert.equal(checkout.amount,charge.balance);
  assert.equal((await student.post('/api/checkouts').send({charge_id:charge.id})).body.id,checkout.id);
  await landlord.post('/api/checkouts').send({charge_id:charge.id}).expect(403);
  await student.get('/api/checkouts/not-an-id').expect(400);
  await student.post('/api/checkouts').send({charge_id:'-'.repeat(36)}).expect(400);
  await landlord.post('/api/payments').send({charge_id:charge.id,amount:1,paid_on:'2026-10-01',method:'Cash',reference:'MANUAL'}).expect(409);
  const other=store.data.charges.find(c=>store.data.leases.find(l=>l.id===c.lease_id).student_id!==DEMO_STUDENT);
  await student.post('/api/checkouts').send({charge_id:other.id}).expect(404);
  await student.post(`/api/checkouts/${checkout.id}/simulate`).send({outcome:'COMPLETED'}).expect(200);
  await student.post(`/api/checkouts/${checkout.id}/simulate`).send({outcome:'COMPLETED'}).expect(200);
  assert.equal((await store.all('payments')).filter(p=>p.reference==='SIMULATED-'+checkout.id).length,1);
  assert.equal((await student.get('/api/rent')).body.charges.find(c=>c.id===charge.id).balance,0);
});
test('failed, cancelled and expired attempts create no payment; invalid outcomes fail',async()=>{
  for(const outcome of ['FAILED','CANCELED','EXPIRED']){
    const store=new LocalStore(),app=createApp({store}),agent=request.agent(app);
    await agent.post('/api/auth/demo').send({role:'student'});
    const charge=(await agent.get('/api/rent')).body.charges.find(c=>c.balance>0);
    const checkout=(await agent.post('/api/checkouts').send({charge_id:charge.id})).body;
    await agent.post(`/api/checkouts/${checkout.id}/simulate`).send({outcome:'invalid'}).expect(400);
    const count=(await store.all('payments')).length;
    await agent.post(`/api/checkouts/${checkout.id}/simulate`).send({outcome}).expect(200);
    assert.equal((await store.all('payments')).length,count);
    await agent.post(`/api/checkouts/${checkout.id}/simulate`).send({outcome:'COMPLETED'}).expect(409);
    await agent.post('/api/checkouts').send({charge_id:charge.id}).expect(201);
  }
});
test('provider verification rejects tokens, wrong amounts, currencies and missing payment ids',()=>{
  assert.equal(verifyWebhook('abc','abc'),true);assert.equal(verifyWebhook('abc','abd'),false);assert.equal(verifyWebhook('',''),false);
  const checkout={id:'a',provider_id:'ps-a',amount:100};
  const session={reference_id:'a',payment_session_id:'ps-a',amount:100,currency:'PHP',session_type:'PAY',status:'COMPLETED',payment_id:'py-a'};
  assert.equal(validateConfirmation(checkout,session),'COMPLETED');
  for(const change of [{amount:1},{currency:'USD'},{reference_id:'b'},{payment_id:null},{session_type:'SAVE'}]) assert.throws(()=>validateConfirmation(checkout,{...session,...change}));
  assert.throws(()=>createXendit({key:'xnd_production_no',origin:'https://example.test'}));
});
test('Xendit fetch is mocked, uses server payload, handles errors and requires test checkout URLs',async()=>{
  const fetcher=mock.fn(async()=>({ok:true,json:async()=>({payment_session_id:'ps-test',payment_link_url:'https://checkout-staging.xendit.co/sessions/ps-test'})}));
  const provider=createXendit({key:'xnd_development_fake',origin:'https://example.test',fetcher});
  const session=await provider.create({id:'test-ref',amount:1200});assert.equal(session.status,'ACTIVE');
  const body=JSON.parse(fetcher.mock.calls[0].arguments[1].body);assert.equal(body.amount,1200);assert.equal(body.capture_method,'AUTOMATIC');
  await assert.rejects(createXendit({key:'xnd_development_fake',origin:'https://example.test',fetcher:mock.fn(async()=>{throw Error('timeout');})}).create({id:'a',amount:100}));
  await assert.rejects(createXendit({key:'xnd_development_fake',origin:'https://example.test',fetcher:mock.fn(async()=>({ok:false}))}).get('missing'));
});
test('campus API geocodes at <=1 request/second, caches, and handles upstream failure',async()=>{
  let now=10000;const waits=[];
  const fetcher=mock.fn(async url=>({ok:true,json:async()=>url.includes('/search?')?[{lat:'16.02',lon:'120.23',display_name:'Campus'}]:{code:'Ok',routes:[{distance:1234,duration:120}]}}));
  const geo=createGeography({fetcher,contact:'test@example.test',clock:()=>now,wait:async ms=>{waits.push(ms);now+=ms;}});
  assert.equal((await geo.route('public sample home','PSU')).kilometers,1.2);
  await geo.route('public sample home','PSU');assert.equal(fetcher.mock.callCount(),3);assert.ok(waits[1]>=1100);
  await assert.rejects(createGeography({contact:'test@example.test',fetcher:mock.fn(async()=>({ok:false}))}).route('house','campus'));
});
test('unmatched listing addresses fall back only to an explicitly labelled city-center estimate',async()=>{
  let time=10000;
  const fetcher=mock.fn(async url=>({ok:true,json:async()=>url.includes('unmatched')?[]:url.includes('/search?')?[{lat:'16',lon:'120',display_name:'Public city or campus'}]:{code:'Ok',routes:[{distance:1000,duration:60}]}}));
  const geo=createGeography({fetcher,contact:'https://example.test',clock:()=>time,wait:async ms=>{time+=ms;}});
  const result=await geo.route('unmatched public listing','Campus','Public city');
  assert.match(result.origin.approximation,/not the boarding house location/);
  assert.equal(result.kilometers,1);
});
test('native fetch endpoint smoke test checks JSON and closes the test server',async()=>{
  const server=createApp().listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  try {const response=await fetch(`http://127.0.0.1:${server.address().port}/api/listings`);assert.equal(response.status,200);assert.ok(Array.isArray(await response.json()));}
  finally {await new Promise(r=>server.close(r));}
});
