-- Backend-only outbox. No historical backfill and no Auth changes.
create schema if not exists haya_private;
revoke all on schema haya_private from public,anon,authenticated;
create table if not exists haya_private.notification_settings (
  id boolean primary key default true check(id), enabled boolean not null default false
);
insert into haya_private.notification_settings(id) values(true) on conflict do nothing;
create table if not exists haya_private.email_outbox (
  id uuid primary key default gen_random_uuid(), event_key text not null unique,
  recipient_id uuid not null references public.profiles(id), kind text not null,
  charge_id uuid references public.charges(id), subject text not null, body text not null,
  available_at timestamptz not null default now(), created_at timestamptz not null default now(),
  status text not null default 'pending' check(status in ('pending','sending','sent','skipped','uncertain')),
  claimed_at timestamptz, sent_at timestamptz, gmail_id text
);
create index if not exists email_outbox_pending on haya_private.email_outbox(available_at) where status='pending';
revoke all on all tables in schema haya_private from public,anon,authenticated;

create or replace function haya_private.queue_email_event() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,haya_private as $$
declare recipient uuid; home text; person text; content text; heading text; bill uuid; category text;
begin
  if not (select enabled from haya_private.notification_settings where id=true) then return new; end if;
  if tg_table_name='inquiries' then
    if tg_op='UPDATE' and new.reply is not distinct from old.reply then return new; end if;
    select l.owner_id,l.title into recipient,home from public.listings l where l.id=new.listing_id;
    if tg_op='INSERT' then
      heading:='New inquiry'; person:=new.student_name;
    else
      recipient:=new.student_id; heading:='New inquiry reply'; person:='Your landlord';
    end if;
    content:=format('%s sent an inquiry message about %s. Sign in to Haya to view and reply.',person,home);
  elsif tg_table_name='inquiry_messages' then
    select case when new.sender_id=i.student_id then l.owner_id else i.student_id end,l.title,p.name
      into recipient,home,person from public.inquiries i join public.listings l on l.id=i.listing_id
      join public.profiles p on p.id=new.sender_id where i.id=new.inquiry_id;
    heading:='New inquiry message';
    content:=format('%s sent you a message about %s. Sign in to Haya to view and reply.',person,home);
  elsif tg_table_name='leases' then
    recipient:=new.student_id; heading:='Your tenancy details';
    select l.title||E'\nAddress: '||l.address||E'\nLandlord: '||p.name||E'\nPhone: '||coalesce(nullif(p.phone,''),'Not provided')
      into home from public.listings l join public.profiles p on p.id=new.landlord_id where l.id=new.listing_id;
    content:=format('%s\nRoom: %s\nMonthly rent: PHP %s\nTenancy: %s to %s\nMonthly due day: %s',home,new.room,new.monthly_rent,new.start_date,new.end_date,new.due_day);
  elsif tg_table_name='payments' then
    select le.student_id,l.title into recipient,home from public.charges c join public.leases le on le.id=c.lease_id join public.listings l on l.id=le.listing_id where c.id=new.charge_id;
    bill:=new.charge_id; heading:='Payment recorded';
    if new.method in ('Simulated','Xendit test','HitPay sandbox') then heading:='TEST PAYMENT - No real money'; end if;
    content:=format('%s\nAmount recorded: PHP %s\nPayment date: %s\nMethod: %s\nReference: %s',home,new.amount,new.paid_on,new.method,new.reference);
  elsif tg_table_name='charges' then
    select le.student_id,l.title into recipient,home from public.leases le join public.listings l on l.id=le.listing_id where le.id=new.lease_id;
    -- Schedule only newly created charges, with one upcoming and one overdue reminder.
    foreach category in array array['upcoming','overdue'] loop
      if category='upcoming' and new.due_date < (now() at time zone 'Asia/Manila')::date then continue; end if;
      insert into haya_private.email_outbox(event_key,recipient_id,kind,charge_id,subject,body,available_at)
      values('charges:'||new.id||':'||category,recipient,category,new.id,
        case when category='upcoming' then 'Rent due soon' else 'Rent overdue' end,
        format('%s\nRent period: %s\nDue date: %s',home,new.month,new.due_date),
        greatest(now(),((new.due_date+case when category='upcoming' then -3 else 1 end)::timestamp+interval '9 hours') at time zone 'Asia/Manila'))
      on conflict(event_key) do nothing;
    end loop;
    return new;
  end if;
  insert into haya_private.email_outbox(event_key,recipient_id,kind,charge_id,subject,body)
  values(tg_table_name||':'||new.id||':'||tg_op,recipient,tg_table_name,bill,heading,content)
  on conflict(event_key) do nothing;
  return new;
end $$;
revoke all on function haya_private.queue_email_event() from public,anon,authenticated;
drop trigger if exists notification_event on public.inquiries;
create trigger notification_event after insert or update of reply on public.inquiries for each row execute function haya_private.queue_email_event();
drop trigger if exists notification_event on public.inquiry_messages;
create trigger notification_event after insert on public.inquiry_messages for each row execute function haya_private.queue_email_event();
drop trigger if exists notification_event on public.leases;
create trigger notification_event after insert on public.leases for each row execute function haya_private.queue_email_event();
drop trigger if exists notification_event on public.charges;
create trigger notification_event after insert on public.charges for each row execute function haya_private.queue_email_event();
drop trigger if exists notification_event on public.payments;
create trigger notification_event after insert on public.payments for each row execute function haya_private.queue_email_event();
