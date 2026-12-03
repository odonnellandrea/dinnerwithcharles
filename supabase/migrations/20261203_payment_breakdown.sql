-- A snapshot of what each payment was for, saved when the order is paid, so an old order's
-- breakdown never changes if a customer's delivery fee or prices change later. All in cents.
--   food_cents      food after any discount, before tax
--   delivery_cents  delivery fee charged on this order
--   discount_cents  discount already taken off the food
--   due_cents       what the order cost when it was paid (amount_cents is what actually arrived)
--   delivery_override_cents  set when the admin adjusts this one order's delivery fee (for example
--                   when a customer paid a different amount); the order is priced with it from then on.
-- Run in the Supabase SQL editor (safe to re-run).
alter table public.order_payments add column if not exists food_cents integer;
alter table public.order_payments add column if not exists delivery_cents integer;
alter table public.order_payments add column if not exists discount_cents integer;
alter table public.order_payments add column if not exists due_cents integer;
alter table public.order_payments add column if not exists delivery_override_cents integer;
