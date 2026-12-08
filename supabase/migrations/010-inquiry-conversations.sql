-- Append-only conversation messages. Original inquiry/reply remain visible.
create table if not exists public.inquiry_messages (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.inquiries(id),
  sender_id uuid not null references public.profiles(id),
  message text not null check(char_length(btrim(message)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists inquiry_messages_thread on public.inquiry_messages(inquiry_id,created_at,id);
alter table public.inquiry_messages enable row level security;
revoke all on public.inquiry_messages from anon,authenticated;
grant select,insert on public.inquiry_messages to authenticated;
create policy inquiry_messages_read on public.inquiry_messages for select to authenticated using (
  exists(select 1 from public.inquiries i join public.listings l on l.id=i.listing_id
    where i.id=inquiry_id and (i.student_id=auth.uid() or l.owner_id=auth.uid()))
);
create policy inquiry_messages_send on public.inquiry_messages for insert to authenticated with check (
  sender_id=auth.uid() and exists(select 1 from public.inquiries i join public.listings l on l.id=i.listing_id
    where i.id=inquiry_id and (i.student_id=auth.uid() or l.owner_id=auth.uid()))
);
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(
    select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='inquiry_messages'
  ) then alter publication supabase_realtime add table public.inquiry_messages; end if;
end $$;
