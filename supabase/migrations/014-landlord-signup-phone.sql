-- Persist signup contact atomically with the auth profile; existing accounts stay unchanged.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public as $$
declare contact text;
begin
  contact:=btrim(coalesce(new.raw_user_meta_data->>'phone',''));
  if char_length(contact)>32 or (contact<>'' and contact !~ '^\+?[0-9 ()-]+$') then
    raise exception 'Enter a valid phone number with 7-15 digits.';
  end if;
  contact:=regexp_replace(contact,'[ ()-]','','g');
  if contact<>'' and contact !~ '^\+?[0-9]{7,15}$' then
    raise exception 'Enter a valid phone number with 7-15 digits.';
  end if;
  insert into public.profiles(id,name,email,role,phone)
  values(new.id,left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'),''),'New member'),100),
    lower(new.email),case when new.raw_user_meta_data->>'role'='landlord' then 'landlord' else 'student' end,contact);
  return new;
end $$;
revoke all on function public.handle_new_user() from public,anon,authenticated;
