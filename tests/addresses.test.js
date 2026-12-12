import {test} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {addressChoices,structuredAddress} from '../server/addresses.js';
import {createApp} from '../server/app.js';
import {LocalStore} from '../server/store.js';

test('dependent address options and generated address use matching parent codes',()=>{
  const province=addressChoices().find(x=>x.name==='Pangasinan');
  const city=addressChoices({province:province.code}).find(x=>/Dagupan/.test(x.name));
  const barangay=addressChoices({city:city.code})[0];
  const input={province_code:province.code,city_code:city.code,barangay_code:barangay.code,street:'12 Perez Boulevard'};
  assert.match(structuredAddress(input).address,/Pangasinan, Philippines$/);
  assert.throws(()=>structuredAddress({...input,province_code:'012800000'}),/valid province/);
});

test('listing saves retain confirmed coordinates, recompute distance and reject mismatched address parents',async()=>{
  const store=new LocalStore();const calls=[];
  const app=createApp({store,allowDemoLogin:true,geography:{route:async(...args)=>{calls.push(args);return {kilometers:2.7};}}});
  const landlord=request.agent(app);
  await landlord.post('/api/auth/demo').send({role:'landlord'}).expect(200);
  const province=addressChoices().find(x=>x.name==='Pangasinan'),city=addressChoices({province:province.code})[0],barangay=addressChoices({city:city.code})[0];
  const location={province_code:province.code,city_code:city.code,barangay_code:barangay.code,street:'12 Main Road',origin:{lat:16.04,lon:120.33},destination:{lat:16.05,lon:120.34}};
  const data={...store.data.listings[0],campus:'Test campus, Pangasinan',location,distance:99};
  const created=await landlord.post('/api/listings').send(data).expect(201);
  assert.equal(created.body.distance,2.7);assert.deepEqual(created.body.location,location);
  assert.match(created.body.address,/12 Main Road/);assert.equal(calls.length,1);
  await landlord.put('/api/listings/'+created.body.id).send({...data,location:{...location,barangay_code:'bad'}}).expect(400);
  await request(app).post('/api/listing-distance').send({}).expect(401);
  await request(app).post('/api/auth/demo').send({role:'student'}).expect(200);
  const result=await request(app).get('/api/listings/'+created.body.id+'/campus-route?campus='+encodeURIComponent(data.campus)).expect(200);
  assert.equal(result.body.kilometers,2.7);assert.deepEqual(calls[1][3].origin,location.origin);
});
