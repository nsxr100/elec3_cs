-- Existing free-text listings stay readable. Updated listings carry confirmed pins.
alter table public.listings add column if not exists location jsonb;
alter table public.listings add constraint listings_location_object
  check (location is null or jsonb_typeof(location)='object');
notify pgrst, 'reload schema';
