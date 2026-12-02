-- Pre-tax and tax, in cents, on every payment, so the books can break them out without recomputing.
-- Written by the checkout (card), the Stripe webhook, the Zelle matcher and Mark paid in the admin.
alter table public.order_payments
  add column if not exists pretax_cents integer,
  add column if not exists tax_cents integer;

alter table public.gift_requests
  add column if not exists pretax_cents integer,
  add column if not exists tax_cents integer;

-- Everything paid before sales tax started (deliveries from 2026-12-07) carried no tax
update public.order_payments p
   set pretax_cents = p.amount_cents, tax_cents = 0
  from (select distinct order_id, delivery_date from public."Orders") o
 where o.order_id = p.order_id
   and p.pretax_cents is null
   and p.amount_cents is not null
   and o.delivery_date < '2026-12-07';
