-- Convert listing requirements to fixed peso amounts; agreed tenancy values stay untouched.
alter table public.listings add column if not exists advance_amount numeric(10,2);
alter table public.listings add column if not exists deposit_amount numeric(10,2);
update public.listings set advance_amount=price*advance_months where advance_amount is null;
update public.listings set deposit_amount=price*deposit_months where deposit_amount is null;
alter table public.listings alter column advance_amount set not null;
alter table public.listings alter column deposit_amount set not null;
do $$ begin
  if not exists(select 1 from pg_constraint where conname='listing_movein_amount_limits' and conrelid='public.listings'::regclass) then
    alter table public.listings add constraint listing_movein_amount_limits check(advance_amount>=0 and advance_amount<=price and deposit_amount>=0 and deposit_amount<=2*price);
  end if;
end $$;
create or replace function public.listing_movein_amounts() returns trigger language plpgsql set search_path=public as $$
begin
  if tg_op='UPDATE' then
    -- Keep older clients functional during deployment. New clients send actual amounts.
    if new.advance_amount is not distinct from old.advance_amount and new.advance_months is distinct from old.advance_months then new.advance_amount:=new.price*new.advance_months;end if;
    if new.deposit_amount is not distinct from old.deposit_amount and new.deposit_months is distinct from old.deposit_months then new.deposit_amount:=new.price*new.deposit_months;end if;
  end if;
  new.advance_amount:=coalesce(new.advance_amount,new.price*new.advance_months);
  new.deposit_amount:=coalesce(new.deposit_amount,new.price*new.deposit_months);
  return new;
end $$;
revoke all on function public.listing_movein_amounts() from public,anon,authenticated;
drop trigger if exists listing_movein_amounts on public.listings;
create trigger listing_movein_amounts before insert or update on public.listings for each row execute function public.listing_movein_amounts();

create or replace function public.lease_movein_terms() returns trigger language plpgsql security definer set search_path=public as $$
declare home public.listings;
begin
  select * into home from public.listings where id=new.listing_id and owner_id=new.landlord_id;
  if not found then raise exception 'Listing owner does not match tenancy';end if;
  if home.advance_amount>new.monthly_rent or home.deposit_amount>2*new.monthly_rent then raise exception 'Listing advance/deposit exceeds the agreed monthly rent limits';end if;
  new.advance_amount:=home.advance_amount;new.deposit_amount:=home.deposit_amount;new.deposit_policy:=home.deposit_policy;
  return new;
end $$;

-- Advance and the remaining first-month rent are separate full-payment charges.
drop index if exists public.charge_one_rent_period;
create unique index charge_one_rent_period on public.charges(lease_id,month) where kind='rent';
create or replace function public.validate_first_month_balance() returns trigger language plpgsql security definer set search_path=public as $$
declare lease public.leases;
begin
  select * into lease from public.leases where id=new.lease_id;
  if new.kind='rent' and lease.advance_amount>0 and new.month=to_char(lease.start_date,'YYYY-MM')
    and (lease.advance_amount>=lease.monthly_rent or new.amount<>lease.monthly_rent-lease.advance_amount) then
    raise exception 'First-month rent must account for the advance already charged';
  end if;
  return new;
end $$;
revoke all on function public.validate_first_month_balance() from public,anon,authenticated;
drop trigger if exists validate_first_month_balance on public.charges;
create trigger validate_first_month_balance before insert on public.charges for each row execute function public.validate_first_month_balance();
create or replace function public.create_movein_charges() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.advance_amount>0 then
    insert into public.charges(lease_id,month,amount,due_date,kind) values(new.id,to_char(new.start_date,'YYYY-MM'),new.advance_amount,new.start_date,'advance');
    if new.advance_amount<new.monthly_rent then
      insert into public.charges(lease_id,month,amount,due_date,kind) values(new.id,to_char(new.start_date,'YYYY-MM'),new.monthly_rent-new.advance_amount,new.start_date,'rent');
    end if;
  end if;
  if new.deposit_amount>0 then
    insert into public.charges(lease_id,month,amount,due_date,kind) values(new.id,to_char(new.start_date,'YYYY-MM'),new.deposit_amount,new.start_date,'deposit');
  end if;
  return new;
end $$;
drop policy if exists charges_add on public.charges;
create policy charges_add on public.charges for insert to authenticated with check(kind='rent' and exists(
  select 1 from public.leases l where l.id=lease_id and l.landlord_id=auth.uid() and l.monthly_rent=amount
  and not(l.advance_amount>0 and month=to_char(l.start_date,'YYYY-MM'))
  and month between to_char(l.start_date,'YYYY-MM') and to_char(l.end_date,'YYYY-MM')
  and due_date=to_date(month||'-'||lpad(l.due_day::text,2,'0'),'YYYY-MM-DD')));

-- Keep receipt wording accurate when an advance is less than a full month's rent.
create or replace function haya_private.label_charge_email() returns trigger language plpgsql security definer set search_path=public,haya_private as $$
declare category text;
begin
  if new.charge_id is null then return new;end if;
  select kind into category from public.charges where id=new.charge_id;
  if category='deposit' and new.kind in ('upcoming','overdue') then return null;end if;
  if category in ('advance','deposit') then
    new.subject:=case when category='deposit' then 'Security deposit | ' else 'Advance rent | ' end||new.subject;
    new.body:=case when category='deposit' then E'Security deposit: held separately from rent income.\n' else E'Advance rent: credited toward the first tenancy month; any remaining rent is a separate balance charge.\n' end||new.body;
  end if;
  return new;
end $$;
notify pgrst,'reload schema';
