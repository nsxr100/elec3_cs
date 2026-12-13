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

test('confirmed endpoints bypass geocoding and keep routing tied to both pins',async()=>{
  const calls=[];
  const geo=createGeography({fetcher:async url=>{calls.push(url);return {ok:true,json:async()=>({code:'Ok',routes:[{distance:1250,duration:240}],waypoints:[{distance:5},{distance:10}]})};}});
  const pins={origin:{lat:16.04,lon:120.33},destination:{lat:16.05,lon:120.34}};
  const result=await geo.route('Home','Campus',undefined,pins);
  assert.equal(result.kilometers,1.3);assert.equal(result.origin.confirmed,true);
  assert.ok(calls[0].includes('120.33,16.04;120.34,16.05'));
  await geo.route('Home','Campus',undefined,pins);assert.equal(calls.length,1);
  await geo.route('Home','Campus',undefined,{...pins,origin:{lat:16.06,lon:120.35}});assert.equal(calls.length,2);
  await assert.rejects(geo.route('Home','Campus',undefined,{origin:{lat:0,lon:0}}),e=>e.status===400);
});

test('route rejects endpoints snapped far from the chosen building',async()=>{
  const geo=createGeography({fetcher:async()=>({ok:true,json:async()=>({code:'Ok',routes:[{distance:100,duration:60}],waypoints:[{distance:700}]})})});
  await assert.rejects(geo.route('Home','Campus',undefined,{origin:{lat:16,lon:120},destination:{lat:16.1,lon:120.1}}),e=>e.status===503);
});

test('property lookup expands Sto and preserves house number, direction and Unicode',async()=>{
  const queries=[];
  const geo=createGeography({wait:async()=>{},fetcher:async url=>{
    const query=new URL(url).searchParams.get('q');queries.push(query);
    return {ok:true,json:async()=>query.includes('Santo Niño')?[{lat:16,lon:120,display_name:query,addresstype:'house',address:{house_number:'48'}}]:[]};
  }});
  const result=await geo.locateProperty({address:'48 Sto. Niño East, Poblacion, Lingayen, Pangasinan, Philippines',street:'48 Sto. Niño East',barangay:'Poblacion',city:'Lingayen',province:'Pangasinan'});
  assert.equal(result.approximation,undefined);assert.equal(result.house_number,'48');
  assert.ok(queries.includes('48 Santo Niño East, Poblacion, Lingayen, Pangasinan, Philippines'));
  const count=queries.length;await geo.geocode(queries[0]);assert.equal(queries.length,count);
});

test('street and area fallbacks are explicitly approximate, outages never trigger fallbacks',async()=>{
  const input={address:'48 Example Road, Poblacion, Lingayen, Pangasinan, Philippines',street:'48 Example Road',barangay:'Poblacion',city:'Lingayen',province:'Pangasinan'};
  let calls=0;
  const street=createGeography({wait:async()=>{},fetcher:async url=>{
    calls++;const q=new URL(url).searchParams.get('q');
    return {ok:true,json:async()=>q.startsWith('48 ')?[]:[{lat:16,lon:120,display_name:q,addresstype:'road'}]};
  }});
  const approximate=await street.locateProperty(input);assert.match(approximate.approximation,/street/);assert.equal(approximate.focusOnly,undefined);
  const count=calls;await street.locateProperty(input);assert.equal(calls,count,'misses and fallback successes are cached');
  const area=createGeography({wait:async()=>{},fetcher:async url=>({ok:true,json:async()=>new URL(url).searchParams.get('q').startsWith('Poblacion,')?[{lat:16,lon:120,display_name:'Poblacion',addresstype:'village'}]:[]})});
  const focus=await area.locateProperty(input);assert.equal(focus.focusOnly,true);assert.match(focus.approximation,/area/);
  let attempts=0;const outage=createGeography({wait:async()=>{},fetcher:async()=>{attempts++;return {ok:false,status:429};}});
  await assert.rejects(outage.locateProperty(input),e=>e.status===503);assert.equal(attempts,1);
});
