-- Haya | ELEC 3 CS-10 | Run once in a NEW Supabase project's SQL Editor.
-- Existing projects: use reviewed migrations instead of blindly rerunning this file.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  email text not null unique,
  role text not null check (role in ('student','landlord'))
);
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id,name,email,role) values(new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'),''),'New member'),100),lower(new.email),case when new.raw_user_meta_data->>'role'='landlord' then 'landlord' else 'student' end);
  return new;
end; $$;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();
create function public.is_landlord() returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id=auth.uid() and role='landlord');
$$;
revoke all on function public.handle_new_user() from public,anon,authenticated;
revoke all on function public.is_landlord() from public,anon;
grant execute on function public.is_landlord() to authenticated;
create table public.listings (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references profiles(id),
  title text not null check (char_length(title) between 1 and 100), city text not null, address text not null,
  price numeric(10,2) not null check (price between 100 and 100000),
  room_type text not null check (room_type in ('Private room','Shared room','Studio','Bedspace')),
  capacity integer not null check (capacity between 1 and 100), available integer not null check(available>=0 and available<=capacity),
  bathrooms integer not null check(bathrooms between 1 and 20), distance numeric(5,2) not null check(distance between 0 and 100),
  amenities text[] not null default '{}', image text not null check(image ~ '^/images/room-[1-6]\.jpg$'),
  description text not null, rules text not null, created_at timestamptz not null default now()
);
create table public.favorites (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles(id) on delete cascade,
  listing_id uuid not null references listings(id) on delete cascade, unique(user_id,listing_id)
);
create table public.inquiries (
  id uuid primary key default gen_random_uuid(), listing_id uuid not null references listings(id),
  student_id uuid not null references profiles(id), student_name text not null,
  message text not null check(char_length(message) between 1 and 2000), reply text not null default '' check(char_length(reply)<=2000),
  status text not null default 'New' check(status in ('New','Replied')), created_at timestamptz not null default now()
);
create table public.leases (
  id uuid primary key default gen_random_uuid(), landlord_id uuid not null references profiles(id), student_id uuid not null references profiles(id),
  tenant_name text not null, tenant_email text not null, listing_id uuid not null references listings(id), room text not null,
  monthly_rent numeric(10,2) not null check(monthly_rent between 100 and 100000), due_day integer not null check(due_day between 1 and 28),
  start_date date not null, end_date date not null check(end_date>=start_date), unique(student_id,listing_id,start_date)
);
create table public.charges (
  id uuid primary key default gen_random_uuid(), lease_id uuid not null references leases(id),
  month text not null check(month ~ '^\d{4}-(0[1-9]|1[0-2])$'), amount numeric(10,2) not null check(amount>0), due_date date not null,
  unique(lease_id,month)
);
create table public.payments (
  id uuid primary key default gen_random_uuid(), charge_id uuid not null references charges(id), amount numeric(10,2) not null check(amount>0),
  paid_on date not null, method text not null check(method in ('Cash','Bank transfer','GCash')), reference text not null unique,
  created_at timestamptz not null default now()
);
create index on listings(owner_id);
create index on inquiries(student_id);
create index on inquiries(listing_id);
create index on leases(landlord_id);
create index on leases(student_id);
create index on charges(lease_id);
create index on payments(charge_id);
alter table profiles enable row level security;
alter table listings enable row level security;
alter table favorites enable row level security;
alter table inquiries enable row level security;
alter table leases enable row level security;
alter table charges enable row level security;
alter table payments enable row level security;
revoke all on public.profiles,public.listings,public.favorites,public.inquiries,public.leases,public.charges,public.payments from anon,authenticated;
grant select on public.listings to anon;
grant select on public.profiles,public.listings,public.favorites,public.inquiries,public.leases,public.charges,public.payments to authenticated;
grant insert,update,delete on public.listings to authenticated;
grant insert,delete on public.favorites to authenticated;
grant insert on public.inquiries,public.leases,public.charges to authenticated;
grant update(reply,status) on public.inquiries to authenticated;
create policy profiles_read on profiles for select to authenticated using(id=auth.uid());
create policy listings_read on listings for select to anon,authenticated using(true);
create policy listings_add on listings for insert to authenticated with check(owner_id=auth.uid() and public.is_landlord());
create policy listings_edit on listings for update to authenticated using(owner_id=auth.uid() and public.is_landlord()) with check(owner_id=auth.uid());
create policy listings_remove on listings for delete to authenticated using(owner_id=auth.uid() and public.is_landlord());
create policy favorites_read on favorites for select to authenticated using(user_id=auth.uid());
create policy favorites_add on favorites for insert to authenticated with check(user_id=auth.uid());
create policy favorites_remove on favorites for delete to authenticated using(user_id=auth.uid());
create policy inquiries_read on inquiries for select to authenticated using(student_id=auth.uid() or exists(select 1 from listings l where l.id=listing_id and l.owner_id=auth.uid()));
create policy inquiries_add on inquiries for insert to authenticated with check(student_id=auth.uid() and student_name=(select name from profiles where id=auth.uid()) and not public.is_landlord() and reply='' and status='New' and exists(select 1 from listings l where l.id=listing_id and l.available>0));
create policy inquiries_reply on inquiries for update to authenticated using(exists(select 1 from listings l where l.id=listing_id and l.owner_id=auth.uid())) with check(exists(select 1 from listings l where l.id=listing_id and l.owner_id=auth.uid()));
create policy leases_read on leases for select to authenticated using(landlord_id=auth.uid() or student_id=auth.uid());
create function public.find_student_by_email(student_email text) returns table(id uuid,name text,email text,role text)
language sql stable security definer set search_path=public as $$
  select p.id,p.name,p.email,p.role from profiles p where public.is_landlord() and p.role='student' and lower(p.email)=lower(student_email);
$$;
revoke all on function public.find_student_by_email(text) from public,anon;
grant execute on function public.find_student_by_email(text) to authenticated;
create policy leases_add on leases for insert to authenticated with check(landlord_id=auth.uid() and public.is_landlord() and exists(select 1 from listings l where l.id=listing_id and l.owner_id=auth.uid() and l.available>0) and exists(select 1 from public.find_student_by_email(tenant_email) p where p.id=student_id));
create policy charges_read on charges for select to authenticated using(exists(select 1 from leases l where l.id=lease_id and (l.landlord_id=auth.uid() or l.student_id=auth.uid())));
create policy charges_add on charges for insert to authenticated with check(exists(select 1 from leases l where l.id=lease_id and l.landlord_id=auth.uid() and l.monthly_rent=amount and month between to_char(l.start_date,'YYYY-MM') and to_char(l.end_date,'YYYY-MM') and due_date=to_date(month||'-'||lpad(l.due_day::text,2,'0'),'YYYY-MM-DD')));
create policy payments_read on payments for select to authenticated using(exists(select 1 from charges c join leases l on l.id=c.lease_id where c.id=charge_id and (l.landlord_id=auth.uid() or l.student_id=auth.uid())));
-- The only payment-write entry point locks the charge before computing its balance.
create function public.record_payment(charge_id uuid,amount numeric,paid_on date,method text,reference text)
returns public.payments language plpgsql security definer set search_path=public as $$
declare bill charges; paid numeric; result payments;
begin
  select * into bill from charges c where c.id=record_payment.charge_id for update;
  if not found or not exists(select 1 from leases l where l.id=bill.lease_id and l.landlord_id=auth.uid()) then raise exception 'Charge not found or not authorized'; end if;
  if amount<=0 or amount<>round(amount,2) or paid_on>(now() at time zone 'Asia/Manila')::date or method not in ('Cash','Bank transfer','GCash') or char_length(trim(reference)) not between 1 and 100 then raise exception 'Invalid payment'; end if;
  select coalesce(sum(p.amount),0) into paid from payments p where p.charge_id=bill.id;
  if amount>bill.amount-paid then raise exception 'Payment exceeds balance'; end if;
  insert into payments(charge_id,amount,paid_on,method,reference) values(bill.id,amount,paid_on,method,trim(reference)) returning * into result;
  return result;
end; $$;
revoke all on function public.record_payment(uuid,numeric,date,text,text) from public,anon;
grant execute on function public.record_payment(uuid,numeric,date,text,text) to authenticated;
