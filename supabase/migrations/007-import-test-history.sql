-- Retain imported simulation evidence without allowing active simulated checkouts.
alter table public.payments add column if not exists simulated boolean not null default false;
alter table public.checkouts drop constraint checkouts_provider_check;
alter table public.checkouts add constraint checkouts_provider_check
  check(provider in ('xendit-test','hitpay-sandbox') or
    (provider='simulated' and status in ('PAID','FAILED','EXPIRED','CANCELED')));
