import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGmailSender} from '../server/gmail.js';
const config={clientId:'test-client',clientSecret:'test-secret',refreshToken:'test-refresh',sender:'haya@example.com'};
test('Gmail notifications refresh OAuth tokens, encode MIME safely and reuse access tokens',async()=>{
  const calls=[];
  const send=createGmailSender({...config,fetcher:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>url.includes('/token')?{access_token:'test-access',expires_in:3600}:{id:'sent-1'}};}});
  await send({to:'tenant@example.com',subject:'Haya receipt: ₱3,500',text:'TEST PAYMENT — No real money was transferred.'});
  await send({to:'owner@example.com',subject:'New inquiry',text:'Open Haya to read it.'});
  assert.equal(calls.filter(x=>x.url.includes('/token')).length,1);
  const mime=Buffer.from(JSON.parse(calls[1].options.body).raw,'base64url').toString();
  assert.match(mime,/From: Haya <haya@example.com>/);assert.match(mime,/To: tenant@example.com/);
  assert.ok(mime.includes(Buffer.from('Haya receipt: ₱3,500').toString('base64')));
  await assert.rejects(send({to:'tenant@example.com\r\nBcc: other@example.com',subject:'Invalid',text:'x'}),/Invalid/);
  await assert.rejects(send({to:'tenant@example.com',subject:'Injected\nheader',text:'x'}),/Invalid/);
});
test('Gmail sender retries only unauthorized token and surfaces quota errors without blind resend',async()=>{
  let tokens=0,sends=0;
  const send=createGmailSender({...config,fetcher:async url=>url.includes('/token')?{ok:true,json:async()=>({access_token:'token-'+(++tokens)})}:{ok:++sends>1,status:sends===1?401:200,json:async()=>({id:'sent'})}});
  assert.deepEqual(await send({to:'tenant@example.com',subject:'Hello',text:'body'}),{id:'sent'});assert.equal(tokens,2);
  let attempts=0;
  const limited=createGmailSender({...config,fetcher:async url=>url.includes('/token')?{ok:true,json:async()=>({access_token:'x'})}:{ok:false,status:429,...(++attempts,{})}});
  await assert.rejects(limited({to:'tenant@example.com',subject:'Hello',text:'body'}),/429/);assert.equal(attempts,1);
});
