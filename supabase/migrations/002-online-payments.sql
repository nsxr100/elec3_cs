-- Apply after schema.sql. Backend DATABASE_URL is required for Xendit confirmation.
-- The browser only receives the anon key; direct checkout/payment writes are denied.
create table public.checkouts (
  id uuid primary key, charge_id uuid not null references charges(id), student_id uuid not null references profiles(id),
  amount numeric(10,2) not null check(amount>0), currency text not null check(currency='PHP'),
  provider text not null check(provider='xendit-test'),
  status text not null check(status in ('CREATING','ACTIVE','PAID','FAILED','EXPIRED','CANCELED')),
  provider_id text unique, checkout_url text, payment_reference text unique,
  created_at timestamptz not null default now()
);
create unique index checkout_one_pending on checkouts(charge_id) where status in ('CREATING','ACTIVE');
alter table checkouts enable row level security;
revoke all on checkouts from anon,authenticated;
grant select on checkouts to authenticated;
create policy checkout_read on checkouts for select to authenticated using(student_id=auth.uid() or exists(select 1 from charges c join leases l on l.id=c.lease_id where c.id=charge_id and l.landlord_id=auth.uid()));
alter table payments drop constraint payments_method_check;
alter table payments add constraint payments_method_check check(method in ('Cash','Bank transfer','GCash','Xendit test'));

create or replace function public.record_payment(charge_id uuid,amount numeric,paid_on date,method text,reference text)
returns public.payments language plpgsql security definer set search_path=public as $$
declare bill charges; paid numeric; result payments;
begin
  select * into bill from charges c where c.id=record_payment.charge_id for update;
  if not found or not exists(select 1 from leases l where l.id=bill.lease_id and l.landlord_id=auth.uid()) then raise exception 'Charge not found or not authorized'; end if;
  if exists(select 1 from checkouts x where x.charge_id=bill.id and x.status in ('CREATING','ACTIVE')) then raise exception 'An online checkout is pending'; end if;
  if amount<=0 or amount<>round(amount,2) or paid_on>(now() at time zone 'Asia/Manila')::date or method not in ('Cash','Bank transfer','GCash') or char_length(trim(reference)) not between 1 and 100 then raise exception 'Invalid payment'; end if;
  select coalesce(sum(p.amount),0) into paid from payments p where p.charge_id=bill.id;
  if amount>bill.amount-paid then raise exception 'Payment exceeds balance'; end if;
  insert into payments(charge_id,amount,paid_on,method,reference) values(bill.id,amount,paid_on,method,trim(reference)) returning * into result;
  return result;
end; $$;
revoke all on function public.record_payment(uuid,numeric,date,text,text) from public,anon;
grant execute on function public.record_payment(uuid,numeric,date,text,text) to authenticated;
