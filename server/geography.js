// Campus-distance lookup is deliberate, user-triggered, cached, and never autocomplete.
const problem = message => Object.assign(new Error(message), { status: 503 });
export function createGeography({ fetcher = fetch, clock = () => Date.now(), wait = ms => new Promise(r => setTimeout(r, ms)), contact = process.env.GEOCODING_CONTACT || 'https://github.com/nsxr100/haya-cs10-elec3', base = process.env.GEOCODING_URL || 'https://nominatim.openstreetmap.org' } = {}) {
  const cache = new Map();
  let queue = Promise.resolve(), last = 0;
  async function geocode(query) {
    const key = query.trim().toLowerCase();
    if (cache.has(key) && clock() - cache.get(key).time < 86400000) return cache.get(key).value;
    const job = queue.then(async () => {
      if (cache.has(key) && clock() - cache.get(key).time < 86400000) return cache.get(key).value;
      if (!contact) throw problem('Campus lookup needs GEOCODING_CONTACT configured by the administrator.');
      await wait(Math.max(0, 1100 - (clock() - last)));
      last = clock();
      try {
        const response = await fetcher(`${base}/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(8000), headers: {'User-Agent': `Haya-CS10/1.0 (${contact})`} });
        if (!response.ok) throw new Error('Geocoding unavailable');
        const [place] = await response.json();
        if (!place || !Number.isFinite(Number(place.lat)) || !Number.isFinite(Number(place.lon))) throw new Error('Place not found');
        const value = { lat: Number(place.lat), lon: Number(place.lon), label: place.display_name };
        cache.set(key, { time: clock(), value }); return value;
      } catch { throw problem('Location lookup is unavailable or no match was found. Listings are still available; try a clearer address later.'); }
    });
    queue = job.catch(() => {}); return job;
  }
  async function route(address, campus, fallbackAddress) {
    const key = `route:${address}:${campus}:${fallbackAddress || ''}`;
    if (cache.has(key) && clock() - cache.get(key).time < 86400000) return cache.get(key).value;
    let origin;
    try {origin = await geocode(address);}
    catch(error) {
      if(!fallbackAddress) throw error;
      origin = {...await geocode(fallbackAddress),approximation:'Town/city center only — the public listing address could not be located. This is not the boarding house location.'};
    }
    const destination = await geocode(campus);
    try {
      const response = await fetcher(`https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Routing unavailable');
      const payload = await response.json();
      if (payload.code !== 'Ok' || !payload.routes?.length || !Number.isFinite(payload.routes[0].distance)) throw new Error('No route');
      const value = { origin, destination, kilometers: Math.round(payload.routes[0].distance / 100) / 10, minutes: Math.ceil(payload.routes[0].duration / 60), attribution: '© OpenStreetMap contributors · OSRM. Approximate driving route; verify campus and listing locations.', map: `https://www.openstreetmap.org/?mlat=${origin.lat}&mlon=${origin.lon}#map=15/${origin.lat}/${origin.lon}` };
      cache.set(key, { time: clock(), value }); return value;
    } catch { throw problem('Road routing is temporarily unavailable. Your search and rent records are unchanged.'); }
  }
  return { geocode, route };
}
