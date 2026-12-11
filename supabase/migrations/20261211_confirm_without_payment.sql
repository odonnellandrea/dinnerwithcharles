-- An order the admin confirms before it is paid (regular customers): it counts for the kitchen and gets a
-- normal confirmation, while the payment stays unpaid and is chased with reminders.
--   confirmed_without_payment_at  when the admin confirmed it; null = an unpaid order is still "awaiting payment"
--   last_reminded_at / reminder_count  the payment-due reminders already sent (one a day after confirming, one on delivery morning)
-- Run in the Supabase SQL editor (safe to re-run).
alter table public.order_payments add column if not exists confirmed_without_payment_at timestamptz;
alter table public.order_payments add column if not exists last_reminded_at timestamptz;
alter table public.order_payments add column if not exists reminder_count integer not null default 0;
