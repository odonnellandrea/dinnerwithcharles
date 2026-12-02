-- Zelle receipts forwarded from Gmail (docs/zelle-forwarder.gs → zelle-received function): one row per
-- Chase "You received money" email, matched to an order or left for the admin to place by hand.
-- Applied live on 2026-12-02; kept so a fresh database matches.
create table if not exists public.zelle_receipts (
  id uuid primary key default gen_random_uuid(),
  transaction text not null unique,       -- Chase's transaction number (so a receipt is handled once)
  sender text not null,                   -- who sent it, as Chase prints it
  amount_cents integer not null,
  memo text,
  sent_on text,
  status text not null default 'unmatched' check (status in ('matched', 'unmatched', 'dismissed')),
  order_id text,                          -- the order it paid for, once matched
  possible_order_ids text[],              -- what the matcher thought it might be
  note text,
  created_at timestamptz not null default now()
);
create index if not exists zelle_receipts_status on public.zelle_receipts (status, created_at desc);
alter table public.zelle_receipts enable row level security;
drop policy if exists zelle_receipts_admin on public.zelle_receipts;
create policy zelle_receipts_admin on public.zelle_receipts for all to authenticated using (public.is_admin()) with check (public.is_admin());
