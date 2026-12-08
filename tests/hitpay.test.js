import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import request from 'supertest';
import {createHitPay,normalizeHitPay,verifyHitPayWebhook} from '../server/hitpay.js';
import {createApp} from '../server/app.js';
import {LocalStore} from '../server/store.js';

const reference=randomUUID(),providerId=randomUUID(),origin='https://haya.example.test',salt='endpoint-salt-test';
const response=(changes={})=>({id:providerId,reference_number:reference,amount:'1200.00',currency:'php',status:'pending',allow_repeated_payments:false,url:'https://securecheckout.sandbox.hit-pay.com/payment-request/test/'+providerId+'/checkout',...changes});
test('HitPay uses only sandbox API and authenticated requests, fixed PHP amount and non-repeatable links',async()=>{
  const calls=[];const provider=createHitPay({key:'sandbox-fake',salt,origin,fetcher:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>response()};}});
  assert.equal((await provider.create({id:reference,amount:1200})).provider_id,providerId);
  const payload=JSON.parse(calls[0].options.body);
  assert.equal(calls[0].url,'https://api.sandbox.hit-pay.com/v1/payment-requests');assert.equal(calls[0].options.headers['X-BUSINESS-API-KEY'],'sandbox-fake');
  assert.equal(payload.amount,1200);assert.equal(payload.currency,'PHP');assert.equal(payload.reference_number,reference);assert.equal(payload.allow_repeated_payments,'false');assert.equal(payload.send_email,'false');assert.equal(payload.webhook,undefined);
  assert.equal(payload.redirect_url,origin+'/payment-return');
  assert.equal((await provider.get(providerId)).status,'ACTIVE');
  assert.throws(()=>createHitPay({key:'',salt,origin}));assert.throws(()=>createHitPay({key:'fake',salt:'',origin}));assert.throws(()=>createHitPay({key:'fake',salt,origin:'http://localhost:3001'}));
  await assert.rejects(provider.get('../anything'));
});
test('HitPay rejects mismatched creation, production checkout hosts and malformed/upstream failures',async()=>{
  for(const change of [{url:'https://securecheckout.hit-pay.com/pay'},{url:'https://securecheckout.sandbox.hit-pay.com.evil.test/pay'},{reference_number:randomUUID()},{amount:'1.00'},{currency:'SGD'},{status:'completed'},{allow_repeated_payments:true},{url:'bad'},{id:'bad'}]){
    await assert.rejects(createHitPay({key:'fake',salt,origin,fetcher:async()=>({ok:true,json:async()=>response(change)})}).create({id:reference,amount:1200}));
  }
  for(const fetcher of [async()=>{throw Error('timeout');},async()=>({ok:false}),async()=>({ok:true,json:async()=>{throw Error('invalid');}})])await assert.rejects(createHitPay({key:'fake',salt,origin,fetcher}).get(providerId));
});
test('HitPay normalizes terminal status, receipt references, currency and exact decimal amounts',()=>{
  for(const [status,expected] of Object.entries({pending:'ACTIVE',completed:'COMPLETED',failed:'FAILED',expired:'EXPIRED',canceled:'CANCELED',inactive:'CANCELED'}))assert.equal(normalizeHitPay(response({status})).status,expected);
  const paid=normalizeHitPay(response({status:'completed'}));assert.equal(paid.payment_id,'HITPAY-SANDBOX-'+providerId);assert.equal(paid.currency,'PHP');
  for(const change of [{amount:'NaN'},{amount:'1.001'},{amount:0},{status:'unknown'}])assert.throws(()=>normalizeHitPay(response(change)));
});
test('HitPay HMAC authenticates raw bytes; whitespace, forged signatures and wrong salt fail',()=>{
  const raw=Buffer.from('{ "id": "example" }');const signature=createHmac('sha256',salt).update(raw).digest('hex');
  assert.equal(verifyHitPayWebhook(raw,signature,salt),true);
  assert.equal(verifyHitPayWebhook(Buffer.from(JSON.stringify(JSON.parse(raw))),signature,salt),false);
  for(const [body,sign,key] of [[raw,signature,'wrong'],[raw,'abc',salt],[undefined,signature,salt],[raw,signature,'']])assert.equal(verifyHitPayWebhook(body,sign,key),false);
});
test('HitPay parses correctly grouped amounts and accepts the actual sandbox checkout hostname',async()=>{
  assert.equal(normalizeHitPay(response({amount:'3,500.00'})).amount,3500);
  for(const amount of ['35,00.00','3,50,0.00','3,500.001','3,500PHP',' 3500 '])assert.throws(()=>normalizeHitPay(response({amount})));
  const provider=createHitPay({key:'fake',salt,origin,fetcher:async()=>({ok:true,json:async()=>response({amount:'3,500.00',url:'https://checkout.sandbox.hit-pay.com/pay/'+providerId})})});
  assert.equal((await provider.create({id:reference,amount:3500})).provider_id,providerId);
});
test('HitPay recovery only reads, requires exactly one match, and validates retrieved amount',async()=>{
  const calls=[];const item=response({amount:'3,500.00'});
  const provider=createHitPay({key:'fake',salt,origin,fetcher:async(url,options)=>{calls.push(options.method);return {ok:true,json:async()=>url.includes('?page=')?{data:[item],links:{next:null}}:item};}});
  assert.equal((await provider.recover({id:reference,amount:3500})).provider_id,providerId);assert.deepEqual(calls,['GET','GET']);
  for(const items of [[],[item,item]])await assert.rejects(createHitPay({key:'fake',salt,origin,fetcher:async()=>({ok:true,json:async()=>({data:items})})}).recover({id:reference,amount:3500}));
  await assert.rejects(provider.recover({id:reference,amount:1}));
});
test('local HitPay workflow verifies signed webhook against provider, settles once and exposes no simulator',async()=>{
  const previous=process.env.HITPAY_WEBHOOK_SALT;process.env.HITPAY_WEBHOOK_SALT=salt;
  try{
    const store=new LocalStore();let current,providerGets=0,confirmation;
    const provider={create:async row=>{current=row;return {provider_id:providerId,checkout_url:response().url,status:'ACTIVE'};},get:async()=>{providerGets++;return confirmation||normalizeHitPay(response({reference_number:current.id,status:'completed',amount:current.amount}));}};
    const app=createApp({allowDemoLogin:true,store,paymentMode:'hitpay-sandbox',paymentProvider:()=>provider}),agent=request.agent(app);
    await agent.post('/api/auth/demo').send({role:'student'}).expect(200);
    assert.equal((await agent.get('/api/config')).body.paymentMode,'hitpay-sandbox');
    const charge=(await agent.get('/api/rent')).body.charges.find(c=>c.balance>0);
    const checkout=(await agent.post('/api/checkouts').send({charge_id:charge.id,amount:1}).expect(201)).body;
    assert.equal(checkout.amount,charge.balance);assert.equal(checkout.provider,'hitpay-sandbox');
    await agent.post('/api/checkouts/'+checkout.id+'/simulate').send({outcome:'COMPLETED'}).expect(404);
    const raw=JSON.stringify({id:providerId,status:'completed',amount:0.01});const signature=createHmac('sha256',salt).update(raw).digest('hex');
    await request(app).post('/api/webhooks/hitpay').set('Content-Type','application/json').set('Hitpay-Event-Object','payment_request').set('Hitpay-Signature','0'.repeat(64)).send(raw).expect(401);assert.equal(providerGets,0);
    confirmation=normalizeHitPay(response({reference_number:current.id,status:'completed',amount:'1.00'}));
    await request(app).post('/api/webhooks/hitpay').set('Content-Type','application/json').set('Hitpay-Event-Object','payment_request').set('Hitpay-Signature',signature).send(raw).expect(409);
    assert.equal((await agent.get('/api/rent')).body.charges.find(c=>c.id===charge.id).balance,charge.balance);confirmation=null;
    for(let i=0;i<2;i++)await request(app).post('/api/webhooks/hitpay').set('Content-Type','application/json').set('Hitpay-Event-Object','payment_request').set('Hitpay-Signature',signature).send(raw).expect(200);
    const paid=(await store.all('payments')).filter(p=>p.reference==='HITPAY-SANDBOX-'+providerId);assert.equal(paid.length,1);assert.equal(paid[0].simulated,false);assert.equal(paid[0].method,'HitPay sandbox');
    assert.equal((await agent.get('/api/rent')).body.charges.find(c=>c.id===charge.id).balance,0);
    await agent.post('/api/checkouts/'+checkout.id+'/refresh').send({}).expect(200);
  }finally{if(previous===undefined)delete process.env.HITPAY_WEBHOOK_SALT;else process.env.HITPAY_WEBHOOK_SALT=previous;}
});
test('local simulation cannot authenticate or settle provider webhooks',async()=>{
  const app=createApp({allowDemoLogin:true,store:new LocalStore(),paymentMode:'simulated'});
  await request(app).post('/api/webhooks/hitpay').send({id:providerId}).expect(404);
});
