alter table public.listings add column if not exists campus text not null default 'Pangasinan State University, Lingayen';
alter table public.listings add constraint listings_campus_check check(char_length(campus) between 1 and 200);
-- Preserve the existing bundled-photo allowlist while adding owned upload paths.
do $$ declare old_check text;begin
  select pg_get_expr(conbin,conrelid) into old_check from pg_constraint
    where conrelid='public.listings'::regclass and conname='listings_image_check';
  if old_check is null then raise exception 'Apply migration 005 first';end if;
  alter table public.listings drop constraint listings_image_check;
  execute 'alter table public.listings add constraint listings_image_check check (('||old_check||') or (image ~ ''^/uploads/listings/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'' and split_part(image,''/'',4)=owner_id::text))';
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('listing-photos','listing-photos',true,4194304,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=true,file_size_limit=4194304,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
create policy listing_photos_insert on storage.objects for insert to authenticated
with check(bucket_id='listing-photos' and (storage.foldername(name))[1]=auth.uid()::text and public.is_landlord());
create policy listing_photos_read_own on storage.objects for select to authenticated
using(bucket_id='listing-photos' and (storage.foldername(name))[1]=auth.uid()::text);
create policy listing_photos_delete_own on storage.objects for delete to authenticated
using(bucket_id='listing-photos' and (storage.foldername(name))[1]=auth.uid()::text and public.is_landlord());
