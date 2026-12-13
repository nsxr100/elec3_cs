// Campus-distance lookup is deliberate, user-triggered, cached, and never autocomplete.
const problem = (message, status = 503) => Object.assign(new Error(message), { status });
export function listingLocation(address, city) {
  const parts = [address.trim()];
  if (!address.toLowerCase().includes(city.trim().toLowerCase())) parts.push(city.trim());
  if (!/\bphilippines\b/i.test(parts.join(', '))) parts.push('Philippines');
  return parts.join(', ');
}
export function createGeography({ fetcher = fetch, clock = () => Date.now(), wait = ms => new Promise(r => setTimeout(r, ms)), contact = process.env.GEOCODING_CONTACT || 'https://github.com/nsxr100/haya-cs10-elec3', base = process.env.GEOCODING_URL || 'https://nominatim.openstreetmap.org' } = {}) {
  const cache = new Map(), misses=new Map();
  let queue = Promise.resolve(), last = 0;
  async function search(query) {
    const key = query.trim().toLowerCase();
    if (cache.has(key) && clock() - cache.get(key).time < 86400000) return cache.get(key).value;
    if(misses.has(key)&&clock()-misses.get(key)<300000)throw problem(`No map match found for "${query}". Check the street, city, or campus name.`,422);
    const job = queue.then(async () => {
      if (cache.has(key) && clock() - cache.get(key).time < 86400000) return cache.get(key).value;
      if(misses.has(key)&&clock()-misses.get(key)<300000)throw problem(`No map match found for "${query}". Check the street, city, or campus name.`,422);
      if (!contact) throw problem('Campus lookup needs GEOCODING_CONTACT configured by the administrator.');
      await wait(Math.max(0, 1100 - (clock() - last)));
      last = clock();
      try {
        const response = await fetcher(`${base}/search?format=jsonv2&limit=1&addressdetails=1&countrycodes=ph&q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(8000), headers: {'User-Agent': `Haya-CS10/1.0 (${contact})`} });
        if (!response.ok) throw problem(`The map search service is unavailable (HTTP ${response.status}). Try again later.`);
        const [place] = await response.json();
        if (!place) {misses.set(key,clock());throw problem(`No map match found for "${query}". Check the street, city, or campus name.`, 422);}
        if (!Number.isFinite(Number(place.lat)) || !Number.isFinite(Number(place.lon))) throw problem('The map search service returned invalid coordinates. Try again later.');
        const value = { lat: Number(place.lat), lon: Number(place.lon), label: place.display_name,category:place.addresstype||place.type||'',house_number:place.address?.house_number||'' };
        cache.set(key, { time: clock(), value }); return value;
      } catch (error) { if (error.status) throw error; throw problem('The map search service could not be reached. Try again later.'); }
    });
    queue = job.catch(() => {}); return job;
  }
  async function geocode(query) {
    const normalized=query.normalize('NFC').replace(/(^|,)\s*city of\s+/gi,'$1 ').replace(/\s+city\s*(?=,|$)/gi,'').trim();
    const expanded=normalized.replace(/\bSto\.?(?=\s)/gi,'Santo').replace(/\bSta\.?(?=\s)/gi,'Santa');
    const variants=[...new Set([query,normalized,expanded,expanded.replace(/ñ/gi,letter=>letter==='Ñ'?'N':'n')])];
    let missing;
    for(const variant of variants){
      try{const value=await search(variant);cache.set(query.trim().toLowerCase(),{time:clock(),value});return value;}
      catch(error){if(error.status!==422)throw error;missing=error;}
    }
    throw missing;
  }
  async function locateProperty({address,street,barangay,city,province}){
    const house=street.match(/^\s*(?:#\s*)?(\d+[A-Za-z]?(?:[-/]\d+[A-Za-z]?)?)\b/)?.[1];
    const streetOnly=house?street.replace(/^\s*#?\s*\d+[A-Za-z]?(?:[-/]\d+[A-Za-z]?)?\s*/, '').trim():street.trim();
    const areaKinds=['city','town','village','municipality','administrative','suburb','quarter','neighbourhood','hamlet','county','state','country'];
    const qualify=(point,streetFallback=false)=>{
      if(areaKinds.includes(point.category))return {...point,focusOnly:true,approximation:'Area match only. Place the property pin on the actual building; this is not the house location.'};
      const numberMatches=house&&point.house_number.toLowerCase()===house.toLowerCase();
      if(streetFallback||house&&!numberMatches||!house&&['road','residential','pedestrian','tertiary','secondary','primary'].includes(point.category))return {...point,approximation:'Approximate street location. Move the property pin to the actual building before calculating distance.'};
      return point;
    };
    let area;
    try{const point=qualify(await geocode(address));if(!point.focusOnly)return point;area=point;}
    catch(error){if(error.status!==422)throw error;}
    if(house&&streetOnly){
      try{const point=qualify(await geocode([streetOnly,barangay,city,province,'Philippines'].join(', ')),true);if(!point.focusOnly)return point;area=point;}
      catch(error){if(error.status!==422)throw error;}
    }
    if(area)return area;
    const point=await geocode([barangay,city,province,'Philippines'].join(', '));
    return {...point,focusOnly:true,approximation:'Only the selected area was found. Click your actual building on the map to place the property pin.'};
  }
  async function route(address, campus, fallbackAddress, pins={}) {
    for(const pin of [pins.origin,pins.destination].filter(Boolean)) {
      if(typeof pin.lat!=='number'||typeof pin.lon!=='number'||!Number.isFinite(pin.lat)||!Number.isFinite(pin.lon)||pin.lat<4||pin.lat>22||pin.lon<116||pin.lon>127)throw problem('Select map pins within the Philippines.',400);
    }
    const key = `route:${address}:${campus}:${fallbackAddress || ''}:${JSON.stringify(pins)}`;
    if (cache.has(key) && clock() - cache.get(key).time < 86400000) return cache.get(key).value;
    let origin;
    try {origin = pins.origin?{...pins.origin,label:address,confirmed:true}:await geocode(address);}
    catch(error) {
      if(!fallbackAddress || error.status !== 422) throw error;
      origin = {...await geocode(fallbackAddress),approximation:'Town/city center only — the public listing address could not be located. This is not the boarding house location.'};
    }
    const destination = pins.destination?{...pins.destination,label:campus,confirmed:true}:await geocode(campus);
    try {
      const response = await fetcher(`https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Routing unavailable');
      const payload = await response.json();
      if (payload.code !== 'Ok' || !payload.routes?.length || !Number.isFinite(payload.routes[0].distance)||!Number.isFinite(payload.routes[0].duration)) throw new Error('No route');
      // Reject routing snapped to a road far from either selected endpoint.
      if(payload.waypoints?.some(point=>point.distance>500))throw new Error('No nearby road');
      const value = { origin, destination, kilometers: Math.round(payload.routes[0].distance / 100) / 10, minutes: Math.ceil(payload.routes[0].duration / 60), attribution: '© OpenStreetMap contributors · OSRM. Approximate driving route; verify campus and listing locations.', map: `https://www.openstreetmap.org/?mlat=${origin.lat}&mlon=${origin.lon}#map=15/${origin.lat}/${origin.lon}` };
      cache.set(key, { time: clock(), value }); return value;
    } catch { throw problem('Road routing is temporarily unavailable. Your search and rent records are unchanged.'); }
  }
  return { geocode, route, locateProperty };
}
