-- Apply after 002. Preserve historical Xendit records without relabelling them.
begin;
alter table public.checkouts drop constraint checkouts_provider_check;
alter table public.checkouts add constraint checkouts_provider_check check(provider in ('xendit-test','hitpay-sandbox'));
alter table public.payments drop constraint payments_method_check;
alter table public.payments add constraint payments_method_check check(method in ('Cash','Bank transfer','GCash','Xendit test','HitPay sandbox'));
commit;
