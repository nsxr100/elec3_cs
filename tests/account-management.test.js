import {test} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {createApp} from '../server/app.js';
import {LocalStore} from '../server/store.js';
const pass='OriginalPassword!123',next='ReplacementPassword!456';
async function fixture(){
  const store=new LocalStore(),mails=[],app=createApp({store,paymentMode:'simulated',mailSender:async mail=>mails.push(mail)}),agent=request.agent(app);
  await agent.post('/api/auth/register').send({name:'Account Person',email:'account@example.test',password:pass,role:'student'}).expect(201);
  return {app,agent,store,mails};
}
test('profile edits require authentication and reject role or ownership changes',async()=>{
  const {app,agent}=await fixture();
  await request(app).put('/api/account/profile').send({name:'Stranger'}).expect(401);
  await agent.put('/api/account/profile').send({name:'Changed Person',role:'landlord'}).expect(400);
  await agent.put('/api/account/profile').send({name:123}).expect(400);
  await agent.put('/api/account/profile').set('Origin','https://untrusted.example').send({name:'Changed Person'}).expect(403);
  const r=await agent.put('/api/account/profile').send({name:'Changed Person'}).expect(200);assert.equal(r.body.name,'Changed Person');assert.equal(r.body.role,'student');assert.equal(r.body.password_hash,undefined);
});
test('password change verifies old password, invalidates another session and permits new login',async()=>{
  const {app,agent}=await fixture(),other=request.agent(app);
  await other.post('/api/auth/login').send({email:'account@example.test',password:pass}).expect(200);
  await agent.post('/api/account/password').send({current_password:'wrong',password:next}).expect(400);
  await agent.post('/api/account/password').send({current_password:pass,password:next}).expect(200);
  assert.equal((await other.get('/api/me')).body,null);assert.equal((await agent.get('/api/me')).body.email,'account@example.test');
  await request(app).post('/api/auth/login').send({email:'account@example.test',password:pass}).expect(401);
  await request(app).post('/api/auth/login').send({email:'account@example.test',password:next}).expect(200);
});
test('forgot password returns generic response, hashes tokens, expires and consumes reset links once',async()=>{
  const before=process.env.APP_ORIGIN;process.env.APP_ORIGIN='https://haya.example.test';
  try{
    const {app,agent,store,mails}=await fixture();
    const known=await request(app).post('/api/auth/forgot-password').send({email:'account@example.test'}).expect(200);
    const unknown=await request(app).post('/api/auth/forgot-password').send({email:'absent@example.test'}).expect(200);
    assert.deepEqual(known.body,unknown.body);assert.equal(known.body.token,undefined);assert.equal(mails.length,1);
    const token=new URL(mails[0].url).searchParams.get('token');assert.equal(token.length,64);assert.notEqual(store.data.password_resets[0].digest,token);
    await request(app).post('/api/auth/reset-password').send({token:'f'.repeat(64),password:next}).expect(400);
    await request(app).post('/api/auth/reset-password').send({token,password:next}).expect(200);
    await request(app).post('/api/auth/reset-password').send({token,password:next}).expect(400);
    assert.equal((await agent.get('/api/me')).body,null);
    await request(app).post('/api/auth/login').send({email:'account@example.test',password:next}).expect(200);
    await request(app).post('/api/auth/forgot-password').send({email:'account@example.test'}).expect(200);
    const token2=new URL(mails[1].url).searchParams.get('token');store.data.password_resets[0].expires=Date.now()-1;
    await request(app).post('/api/auth/reset-password').send({token:token2,password:pass}).expect(400);
  }finally{if(before===undefined)delete process.env.APP_ORIGIN;else process.env.APP_ORIGIN=before;}
});
test('email recovery throttles attempts and does not leak a reset link in responses',async()=>{
  const before=process.env.APP_ORIGIN;process.env.APP_ORIGIN='https://haya.example.test';
  try{const {app}=await fixture();for(let i=0;i<5;i++)await request(app).post('/api/auth/forgot-password').send({email:'absent@example.test'}).expect(200);await request(app).post('/api/auth/forgot-password').send({email:'absent@example.test'}).expect(429);}
  finally{if(before===undefined)delete process.env.APP_ORIGIN;else process.env.APP_ORIGIN=before;}
});
