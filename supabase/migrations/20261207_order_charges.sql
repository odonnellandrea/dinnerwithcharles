-- Extra charges tied to an order, paid separately from it: the Uber or delivery cost on a Monday for a
-- customer who didn't pay for it in advance. Each is its own line for the books (own tax, own Stripe
-- payment), never folded into the order's payment. A card payment adds the Stripe processing fee on top
-- (fee_cents) so the full cost nets out; Zelle or cash is the pretax amount plus tax.
-- Run in the Supabase SQL editor (safe to re-run).
create table if not exists public.order_charges (
  id uuid primary key default gen_random_uuid(),
  order_id text not null,
  email text,
  customer_name text,
  kind text not null default 'uber',          -- uber, delivery, other
  note text,
  delivery_date date,
  pretax_cents integer not null,              -- the Uber / delivery cost before tax
  tax_cents integer not null default 0,
  fee_cents integer not null default 0,       -- card processing fee passed on (card only)
  total_cents integer,                        -- what was actually paid (set when paid)
  status text not null default 'unpaid',      -- unpaid, paid, void
  method text,                                -- card, zelle, cash
  paid_at timestamptz,
  paid_via text,                              -- stripe, manual
  stripe_session_id text,
  stripe_payment_intent text,
  pay_url text,
  created_at timestamptz not null default now()
);
create index if not exists order_charges_order on public.order_charges (order_id);
create index if not exists order_charges_session on public.order_charges (stripe_session_id);
alter table public.order_charges enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'order_charges' and policyname = 'order_charges_admin') then
    create policy order_charges_admin on public.order_charges for all using (public.is_admin()) with check (public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'order_charges' and policyname = 'order_charges_own') then
    create policy order_charges_own on public.order_charges for select to authenticated using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
  end if;
end $$;
