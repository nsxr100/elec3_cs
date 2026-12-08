import {test} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {createApp} from '../server/app.js';
import {LocalStore} from '../server/store.js';

test('inquiry participants can exchange repeated messages without overwriting history',async()=>{
  const store=new LocalStore(),app=createApp({store,allowDemoLogin:true});
  const student=request.agent(app),landlord=request.agent(app),stranger=request.agent(app);
  await student.post('/api/auth/demo').send({role:'student'});
  await landlord.post('/api/auth/demo').send({role:'landlord'});
  const home=store.data.listings.find(h=>h.available>0);
  const initial=await student.post('/api/inquiries').send({listing_id:home.id,message:'Can I arrange a viewing?'}).expect(201);
  const url='/api/inquiries/'+initial.body.id+'/messages';
  await request(app).post(url).send({message:'Unauthorized'}).expect(401);
  await stranger.post('/api/auth/register').send({name:'Other student',email:'other-thread@example.test',password:'StudyOnly!2026',role:'student'});
  await stranger.post(url).send({message:'Private'}).expect(404);
  await student.post(url).send({message:'  '}).expect(400);
  await student.post(url).send({message:'Hello',sender_id:home.owner_id}).expect(400);
  for(let n=0;n<6;n++)await (n%2?student:landlord).post(url).send({message:'Follow-up '+n}).expect(201);
  const threads=await student.get('/api/inquiries').expect(200);
  const thread=threads.body.find(i=>i.id===initial.body.id);
  assert.equal(thread.message,'Can I arrange a viewing?');
  assert.equal(thread.messages.length,6);
  assert.equal(new Set(thread.messages.map(m=>m.sender_id)).size,2);
  const hidden=await stranger.get('/api/inquiries').expect(200);
  assert.ok(!hidden.body.some(i=>i.id===thread.id));
});
