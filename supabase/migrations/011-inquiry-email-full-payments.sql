alter table public.inquiries add column student_email text not null default '';
update public.inquiries i set student_email=p.email from public.profiles p where p.id=i.student_id;
create function public.inquiry_student_email() returns trigger language plpgsql security definer set search_path=public as $$
begin select email into new.student_email from public.profiles where id=new.student_id;return new;end; $$;
revoke all on function public.inquiry_student_email() from public,anon,authenticated;
create trigger inquiry_student_email before insert or update on public.inquiries for each row execute function public.inquiry_student_email();

create or replace function public.record_payment(charge_id uuid,amount numeric,paid_on date,method text,reference text)
returns public.payments language plpgsql security definer set search_path=public as $$
declare bill charges; paid numeric; result payments;
begin
  select * into bill from charges c where c.id=record_payment.charge_id for update;
  if not found or not exists(select 1 from leases l where l.id=bill.lease_id and l.landlord_id=auth.uid()) then raise exception 'Charge not found or not authorized'; end if;
  if exists(select 1 from checkouts x where x.charge_id=bill.id and x.status in ('CREATING','ACTIVE')) then raise exception 'An online checkout is pending'; end if;
  if amount<=0 or amount<>round(amount,2) or paid_on>(now() at time zone 'Asia/Manila')::date or method not in ('Cash','Bank transfer','GCash') or char_length(trim(reference)) not between 1 and 100 then raise exception 'Invalid payment'; end if;
  select coalesce(sum(p.amount),0) into paid from payments p where p.charge_id=bill.id;
  if amount<>bill.amount-paid then raise exception 'Pay the full remaining balance. Partial payments are not accepted.'; end if;
  insert into payments(charge_id,amount,paid_on,method,reference) values(bill.id,amount,paid_on,method,trim(reference)) returning * into result;
  return result;
end; $$;
revoke all on function public.record_payment(uuid,numeric,date,text,text) from public,anon;
grant execute on function public.record_payment(uuid,numeric,date,text,text) to authenticated;
