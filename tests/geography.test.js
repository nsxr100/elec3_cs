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

test('unmatched City suffix retries both listing and campus, caches results and respects spacing',async()=>{
  const queries=[],waits=[];let now=10000;
  const geo=createGeography({clock:()=>now,wait:async ms=>{waits.push(ms);now+=ms;},fetcher:async url=>{
    if(!url.includes('/search?'))return {ok:true,json:async()=>({code:'Ok',routes:[{distance:1000,duration:180}]})};
    const query=new URL(url).searchParams.get('q');queries.push(query);
    return {ok:true,json:async()=>query.includes(' City')?[]:[{lat:16,lon:120,display_name:query}]};
  }});
  const address='A. B. Fernandez Avenue, Dagupan City, Philippines',campus='University of Pangasinan, Dagupan City';
  const result=await geo.route(address,campus);
  assert.equal(result.kilometers,1);
  assert.deepEqual(queries,[address,'A. B. Fernandez Avenue, Dagupan, Philippines',campus,'University of Pangasinan, Dagupan']);
  assert.ok(waits.slice(1).every(ms=>ms>=1100));
  await geo.geocode(address);await geo.route(address,campus);
  assert.equal(queries.length,4);
});

test('City names are preserved when matched and outages never trigger a variant search',async()=>{
  let calls=0;
  const geo=createGeography({wait:async()=>{},fetcher:async()=>{calls++;return {ok:false,status:403};}});
  await assert.rejects(geo.geocode('Dagupan City'),error=>error.status===503);
  assert.equal(calls,1);
});
