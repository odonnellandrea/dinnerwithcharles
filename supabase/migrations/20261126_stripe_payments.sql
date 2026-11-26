-- Card and bank payments through Stripe, alongside Zelle and cash confirmed by hand.
--   order_payments.method       card | bank | zelle | cash (how this order is or will be paid)
--   order_payments.status       unpaid | processing (bank debit started, not yet settled) | paid | free
--   stripe_session_id / stripe_payment_intent   for tracing a payment in the Stripe dashboard
--   users.pay_by                the customer's remembered choice at checkout
alter table public.order_payments add column if not exists method text check (method is null or method in ('card', 'bank', 'zelle', 'cash'));
alter table public.order_payments add column if not exists stripe_session_id text;
alter table public.order_payments add column if not exists stripe_payment_intent text;
alter table public.order_payments drop constraint if exists order_payments_status_check;
alter table public.order_payments add constraint order_payments_status_check check (status in ('unpaid', 'processing', 'paid', 'free'));
create unique index if not exists order_payments_session on public.order_payments (stripe_session_id) where stripe_session_id is not null;

alter table public.users add column if not exists pay_by text check (pay_by is null or pay_by in ('card', 'bank', 'zelle', 'cash'));

-- A customer may see the payment state of their own orders (the "paid, thank you" screen reads it)
drop policy if exists order_payments_own on public.order_payments;
create policy order_payments_own on public.order_payments for select
  using (lower(email) = public.jwt_email());
