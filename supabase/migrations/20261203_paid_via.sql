-- How each payment got marked paid, so a reconciliation can tell "the Zelle was seen" from "marked by hand".
--   paid_via   'auto' (Zelle matched by the site), 'receipt' (matched by hand from the receipts list),
--              'manual' (Mark paid tapped, no Zelle seen yet), 'stripe' (card or bank through Stripe)
--   zelle_txn  the Chase transaction number once a real Zelle has been tied to the order
-- Run in the Supabase SQL editor (safe to re-run).
alter table public.order_payments add column if not exists paid_via text;
alter table public.order_payments add column if not exists zelle_txn text;
