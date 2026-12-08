import {test} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApp} from '../server/app.js';
import {LocalStore} from '../server/store.js';

test('listing uploads enforce role, file type, size and photo ownership',async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'haya-photos-'));
  try{
    const store=new LocalStore();
    const app=createApp({store,allowDemoLogin:true,config:{photoDirectory:directory}});
    const landlord=request.agent(app),student=request.agent(app);
    await landlord.post('/api/auth/demo').send({role:'landlord'});
    await student.post('/api/auth/demo').send({role:'student'});
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=','base64');
    await request(app).post('/api/listing-photos').set('Content-Type','image/png').send(png).expect(401);
    await student.post('/api/listing-photos').set('Content-Type','image/png').send(png).expect(403);
    await landlord.post('/api/listing-photos').set('Content-Type','image/png').send(Buffer.from('<svg/>')).expect(400);
    await landlord.post('/api/listing-photos').set('Content-Type','image/png').send(Buffer.alloc(4*1024*1024+1)).expect(413);
    const photo=await landlord.post('/api/listing-photos').set('Content-Type','image/png').send(png).expect(201);
    assert.match(photo.body.image,/^\/uploads\/listings\//);
    const downloaded=await request(app).get(photo.body.image).expect(200);
    assert.deepEqual(downloaded.body,png);
    const {id,owner_id,created_at,...home}=store.data.listings[0];
    await landlord.post('/api/listings').send({...home,title:'Uploaded photo listing',image:photo.body.image,campus:'PSU Lingayen'}).expect(201);
    await landlord.post('/api/listings').send({...home,image:photo.body.image.replace(owner_id,'33333333-3333-4333-8333-333333333333')}).expect(403);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('draft distance lookup requires a landlord and routes the entered address without city fallback',async()=>{
  const calls=[];
  const app=createApp({store:new LocalStore(),allowDemoLogin:true,geography:{route:async(...args)=>{calls.push(args);return {kilometers:2.4,minutes:7};}}});
  const landlord=request.agent(app),student=request.agent(app);
  await landlord.post('/api/auth/demo').send({role:'landlord'});await student.post('/api/auth/demo').send({role:'student'});
  const data={address:'Perez Boulevard',city:'Dagupan City',campus:'University of Pangasinan, Dagupan'};
  await student.post('/api/listing-distance').send(data).expect(403);
  await landlord.post('/api/listing-distance').send({...data,campus:''}).expect(400);
  const result=await landlord.post('/api/listing-distance').send(data).expect(200);
  assert.equal(result.body.kilometers,2.4);
  assert.deepEqual(calls,[[data.address+', '+data.city+', Pangasinan, Philippines',data.campus]]);
});
