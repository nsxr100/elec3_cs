import fs from 'node:fs';
const catalog=JSON.parse(fs.readFileSync(new URL('./address-catalog.json',import.meta.url),'utf8'));
export function addressChoices({province,city}={}) {
  const rows=city?catalog.barangays.filter(x=>x.city===city):province?catalog.cities.filter(x=>x.province===province):catalog.provinces;
  return rows.map(({code,name})=>({code,name:name.trim()})).sort((a,b)=>a.name.localeCompare(b.name));
}
export function structuredAddress(location) {
  const province=catalog.provinces.find(x=>x.code===location.province_code);
  const city=catalog.cities.find(x=>x.code===location.city_code&&x.province===province?.code);
  const barangay=catalog.barangays.find(x=>x.code===location.barangay_code&&x.city===city?.code);
  if(!province||!city||!barangay)throw Object.assign(Error('Choose a valid province, city/municipality and barangay combination.'),{status:400});
  return {city:city.name.trim(),address:[location.street.trim(),barangay.name.trim(),city.name.trim(),province.name.replace(' (no province)','').trim(),'Philippines'].join(', ')};
}
