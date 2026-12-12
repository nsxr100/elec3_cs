// Bundle address choices so opening a listing never depends on a live PSGC API.
import fs from 'node:fs/promises';
const base='https://psgc.cloud/api/v2';
async function get(path){const response=await fetch(base+'/'+path,{signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Address catalog download failed: '+response.status);const result=await response.json();if(!Array.isArray(result.data))throw Error('Invalid address catalog response');return result.data;}
const [p,c,r]=await Promise.all(['provinces','cities-municipalities','regions'].map(get));
const provinces=p.map(x=>({code:x.code,name:x.name}));
const cities=c.map(x=>{
  const province=p.find(y=>y.name===x.province);
  const region=r.find(y=>y.name===x.region);
  if(!province&&!region)throw Error('Missing city parent: '+x.name);
  const code=province?.code||'region-'+region.code;
  if(!provinces.some(y=>y.code===code))provinces.push({code,name:region.name+' (no province)'});
  return {code:x.code,name:x.name,province:code};
});
const barangays=[];
// Limit concurrent requests while collecting complete region-scoped lists.
for(let i=0;i<r.length;i+=3){
  const batches=await Promise.all(r.slice(i,i+3).map(region=>get('regions/'+region.code+'/barangays')));
  for(const batch of batches)for(const x of batch){
    const city=c.find(y=>y.code===x.code.slice(0,7)+'000')||c.find(y=>y.name===x.city_municipality&&y.region===x.region&&y.province===x.province);
    if(!city)throw Error('Missing barangay parent: '+x.code);
    barangays.push({code:x.code,name:x.name,city:city.code});
  }
}
if(provinces.length<82||cities.length<1600||barangays.length<42000||new Set(barangays.map(x=>x.code)).size!==barangays.length)throw Error('Address catalog is incomplete or duplicated; keeping existing snapshot.');
await fs.writeFile(new URL('../server/address-catalog.json',import.meta.url),JSON.stringify({source:base,retrieved:new Date().toISOString().slice(0,10),provinces,cities,barangays}));
console.log(`Address snapshot saved: ${p.length} provinces, ${cities.length} cities/municipalities, ${barangays.length} barangays.`);
