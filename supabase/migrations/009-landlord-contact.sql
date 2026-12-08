alter table public.profiles add column phone text not null default ''
  check(phone='' or phone ~ '^\+?[0-9]{7,15}$');
grant update(phone) on public.profiles to authenticated;
alter table public.listings add column landlord_name text not null default '';
alter table public.listings add column landlord_phone text not null default '';

-- Only contact data attached to public listings is copied; tenant profiles stay private.
create function public.set_listing_landlord_contact() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  select name,phone into new.landlord_name,new.landlord_phone
  from public.profiles where id=new.owner_id and role='landlord';
  if not found then raise exception 'Listing owner must be a landlord';end if;
  return new;
end; $$;
revoke all on function public.set_listing_landlord_contact() from public,anon,authenticated;
create trigger listing_landlord_contact before insert or update on public.listings
for each row execute function public.set_listing_landlord_contact();

create function public.sync_landlord_listing_contact() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  update public.listings set landlord_name=new.name,landlord_phone=new.phone where owner_id=new.id;
  return new;
end; $$;
revoke all on function public.sync_landlord_listing_contact() from public,anon,authenticated;
create trigger profile_listing_contact after update of name,phone on public.profiles
for each row when(old.name is distinct from new.name or old.phone is distinct from new.phone)
execute function public.sync_landlord_listing_contact();
update public.listings l set landlord_name=p.name,landlord_phone=p.phone
from public.profiles p where p.id=l.owner_id;
