-- Existing listings/tenancies keep zero move-in requirements. Never backfill debts.
alter table public.listings add column if not exists advance_months integer not null default 0 check(advance_months between 0 and 1);
alter table public.listings add column if not exists deposit_months integer not null default 0 check(deposit_months between 0 and 2);
alter table public.listings add column if not exists deposit_policy text not null default '' check(char_length(deposit_policy)<=2000);
alter table public.leases add column if not exists advance_amount numeric(10,2) not null default 0 check(advance_amount>=0 and advance_amount<=monthly_rent);
alter table public.leases add column if not exists deposit_amount numeric(10,2) not null default 0 check(deposit_amount>=0 and deposit_amount<=2*monthly_rent);
alter table public.leases add column if not exists deposit_policy text not null default '';
alter table public.charges add column if not exists kind text not null default 'rent' check(kind in ('rent','advance','deposit'));
alter table public.charges drop constraint if exists charges_lease_id_month_key;
create unique index if not exists charge_one_rent_period on public.charges(lease_id,month) where kind in ('rent','advance');
create unique index if not exists charge_one_movein on public.charges(lease_id,kind) where kind in ('advance','deposit');

create or replace function public.lease_movein_terms() returns trigger language plpgsql security definer set search_path=public as $$
declare home public.listings;
begin
  select * into home from public.listings where id=new.listing_id and owner_id=new.landlord_id;
  if not found then raise exception 'Listing owner does not match tenancy'; end if;
  new.advance_amount:=round(new.monthly_rent*home.advance_months,2);
  new.deposit_amount:=round(new.monthly_rent*home.deposit_months,2);
  new.deposit_policy:=home.deposit_policy;
  return new;
end $$;
revoke all on function public.lease_movein_terms() from public,anon,authenticated;
drop trigger if exists lease_movein_terms on public.leases;
create trigger lease_movein_terms before insert on public.leases for each row execute function public.lease_movein_terms();
create or replace function public.create_movein_charges() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.advance_amount>0 then
    insert into public.charges(lease_id,month,amount,due_date,kind) values(new.id,to_char(new.start_date,'YYYY-MM'),new.advance_amount,new.start_date,'advance');
  end if;
  if new.deposit_amount>0 then
    insert into public.charges(lease_id,month,amount,due_date,kind) values(new.id,to_char(new.start_date,'YYYY-MM'),new.deposit_amount,new.start_date,'deposit');
  end if;
  return new;
end $$;
revoke all on function public.create_movein_charges() from public,anon,authenticated;
drop trigger if exists lease_movein_charges on public.leases;
create trigger lease_movein_charges after insert on public.leases for each row execute function public.create_movein_charges();
drop policy if exists charges_add on public.charges;
create policy charges_add on public.charges for insert to authenticated with check(kind='rent' and exists(
  select 1 from public.leases l where l.id=lease_id and l.landlord_id=auth.uid() and l.monthly_rent=amount
  and month between to_char(l.start_date,'YYYY-MM') and to_char(l.end_date,'YYYY-MM')
  and due_date=to_date(month||'-'||lpad(l.due_day::text,2,'0'),'YYYY-MM-DD')));

create table if not exists public.deposit_entries(
  id uuid primary key default gen_random_uuid(),lease_id uuid not null references public.leases(id),
  kind text not null check(kind in ('interest','deduction','refund')),
  amount numeric(10,2) not null check(amount>0),reason text not null check(char_length(reason) between 3 and 2000),
  reference text not null unique check(char_length(reference) between 1 and 100),recorded_on date not null,
  created_at timestamptz not null default now()
);
alter table public.deposit_entries enable row level security;
revoke all on public.deposit_entries from public,anon,authenticated;
grant select on public.deposit_entries to authenticated;
drop policy if exists deposit_entries_read on public.deposit_entries;
create policy deposit_entries_read on public.deposit_entries for select to authenticated using(exists(
  select 1 from public.leases l where l.id=lease_id and (l.student_id=auth.uid() or l.landlord_id=auth.uid())));

create or replace function public.record_deposit_entry(lease_id uuid,kind text,amount numeric,reason text,reference text,recorded_on date)
returns public.deposit_entries language plpgsql security definer set search_path=public as $$
declare lease public.leases;bill public.charges;received numeric;held numeric;result public.deposit_entries;
begin
  select * into lease from public.leases l where l.id=record_deposit_entry.lease_id and l.landlord_id=auth.uid();
  if not found then raise exception 'Tenancy not found or not authorized'; end if;
  select * into bill from public.charges c where c.lease_id=lease.id and c.kind='deposit' for update;
  if not found then raise exception 'No deposit required'; end if;
  if kind is null or kind not in ('interest','deduction','refund') or amount is null or amount<=0 or amount>200000 or amount<>round(amount,2)
    or reason is null or char_length(trim(reason)) not between 3 and 2000 or reference is null or char_length(trim(reference)) not between 1 and 100
    or recorded_on is null or recorded_on>(now() at time zone 'Asia/Manila')::date then raise exception 'Invalid deposit entry'; end if;
  select coalesce(sum(p.amount),0) into received from public.payments p where p.charge_id=bill.id;
  if received<bill.amount then raise exception 'Security deposit must be fully paid before settlement'; end if;
  select received+coalesce(sum(case when e.kind='interest' then e.amount else -e.amount end),0) into held
    from public.deposit_entries e where e.lease_id=lease.id;
  if kind<>'interest' and amount>held then raise exception 'Amount exceeds the deposit held'; end if;
  insert into public.deposit_entries(lease_id,kind,amount,reason,reference,recorded_on)
    values(lease.id,kind,amount,trim(reason),trim(reference),recorded_on) returning * into result;
  return result;
end $$;
revoke all on function public.record_deposit_entry(uuid,text,numeric,text,text,date) from public,anon;
grant execute on function public.record_deposit_entry(uuid,text,numeric,text,text,date) to authenticated;

-- Add charge type to receipt notifications; deposit reminders must not be called rent.
create or replace function haya_private.label_charge_email() returns trigger language plpgsql security definer set search_path=public,haya_private as $$
declare category text;
begin
  if new.charge_id is null then return new;end if;
  select kind into category from public.charges where id=new.charge_id;
  if category='deposit' and new.kind in ('upcoming','overdue') then return null;end if;
  if category in ('advance','deposit') then
    new.subject:=case when category='deposit' then 'Security deposit | ' else 'Advance rent | ' end||new.subject;
    new.body:=case when category='deposit' then E'Security deposit: held separately from rent income.\n' else E'Advance rent: covers the first tenancy month; do not charge this month again.\n' end||new.body;
  end if;
  return new;
end $$;
revoke all on function haya_private.label_charge_email() from public,anon,authenticated;
drop trigger if exists label_charge_email on haya_private.email_outbox;
create trigger label_charge_email before insert on haya_private.email_outbox for each row execute function haya_private.label_charge_email();

do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(
    select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='deposit_entries') then
    alter publication supabase_realtime add table public.deposit_entries;
  end if;
end $$;
notify pgrst,'reload schema';
