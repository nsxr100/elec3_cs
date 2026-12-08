import { createClient } from '@supabase/supabase-js';
export let config;
export let supabase;
export async function uploadListingPhoto(file) {
  const headers={'Content-Type':file.type};
  if(supabase){const {data}=await supabase.auth.getSession();if(data.session)headers.Authorization=`Bearer ${data.session.access_token}`;}
  const response=await fetch('/api/listing-photos',{method:'POST',headers,body:file});
  const data=await response.json();
  if(!response.ok)throw Error(data.message||'Photo upload failed.');
  return data.image;
}
export async function initialize() {
  config = await fetch('/api/config').then(r => { if (!r.ok) throw new Error('Cannot reach the server. Start it with npm run dev.'); return r.json(); });
  if (config.mode === 'supabase') supabase = createClient(config.supabaseUrl, config.supabaseKey);
  return config;
}
export async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  const response = await fetch(`/api${path}`, { ...options, headers, body: options.body ? JSON.stringify(options.body) : undefined });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Request failed. Please try again.');
  return data;
}
