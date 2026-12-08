import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGeography,listingLocation} from '../server/geography.js';

test('listing lookup preserves Baguio rather than forcing Pangasinan',()=>{
  assert.equal(listingLocation('86 General Luna Road Kabayanihan','Baguio City'),'86 General Luna Road Kabayanihan, Baguio City, Philippines');
  assert.equal(listingLocation('General Luna Road, Baguio City, Philippines','Baguio City'),'General Luna Road, Baguio City, Philippines');
});

test('map failures distinguish missing locations from service failures',async()=>{
  const missing=createGeography({wait:async()=>{},fetcher:async()=>({ok:true,json:async()=>[]})});
  await assert.rejects(missing.route('General Luna Road, Baguio City','Saint Louis University'),error=>error.status===422&&error.message.includes('General Luna Road'));
  let calls=0;
  const unavailable=createGeography({wait:async()=>{},fetcher:async()=>{calls++;return {ok:false,status:429};}});
  await assert.rejects(unavailable.route('Home','Campus','City'),error=>error.status===503&&error.message.includes('429'));
  assert.equal(calls,1,'service outages must not trigger a misleading city fallback');
});
