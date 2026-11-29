-- Gift page, third pass: the buyer pays by card on the page (Stripe Checkout), so a request records
-- its payment and can be 'paid'. Already applied live on 2026-11-28; kept so a fresh database matches.
alter table public.gift_requests drop constraint if exists gift_requests_status_check;
alter table public.gift_requests add constraint gift_requests_status_check
  check (status in ('new', 'paid', 'contacted', 'confirmed', 'declined'));
alter table public.gift_requests add column if not exists amount_cents integer;
alter table public.gift_requests add column if not exists paid_at timestamptz;
alter table public.gift_requests add column if not exists stripe_session_id text;
alter table public.gift_requests add column if not exists stripe_payment_intent text;
alter table public.gift_requests add column if not exists linked_email text;  -- the recipient's account, once the gift is put on as credit
