import fs from 'node:fs';
import { seed } from '../server/seed.js';
const quote = value => `'${String(value).replaceAll("'", "''")}'`;
const rows = seed().listings.map(h => `(${quote(h.id)},landlord,${quote(h.title)},${quote(h.city)},${quote(h.address)},${h.price},${quote(h.room_type)},${h.capacity},${h.available},${h.bathrooms},${h.distance},ARRAY[${h.amenities.map(quote).join(',')}],${quote(h.image)},${quote(h.description)},${quote(h.rules)})`);
fs.writeFileSync('supabase/seed.sql', `-- OPTIONAL: after a real landlord signs up in Haya, replace the email below.
-- Fictional sample listings only. No auth users, leases, or payments are fabricated.
do $$
declare landlord uuid;
begin
  select id into landlord from public.profiles where email=lower('REPLACE_WITH_LANDLORD_EMAIL') and role='landlord';
  if landlord is null then raise exception 'Create a landlord account and replace the email in this script first.'; end if;
  insert into public.listings(id,owner_id,title,city,address,price,room_type,capacity,available,bathrooms,distance,amenities,image,description,rules) values
  ${rows.join(',\n  ')}
  on conflict(id) do nothing;
end; $$;
`);
console.log('Prepared optional fictional Supabase listing seed.');
