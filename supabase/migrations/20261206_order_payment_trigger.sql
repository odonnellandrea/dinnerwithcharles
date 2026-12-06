-- Every order a customer places gets an unpaid payment record the moment it is saved, so an order can
-- never sit with "no payment" and look confirmed because a later step (choosing card or Zelle, the
-- confirmation email) failed or never ran. Complimentary customers pay nothing and are skipped; an
-- admin adding an order for someone else is left alone. Run in the Supabase SQL editor (safe to re-run).
create or replace function public.ensure_order_payment() returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> lower(coalesce(new.email, '')) then return new; end if;
  if exists (select 1 from public.users u where lower(u.email) = lower(new.email) and u.complimentary is true) then return new; end if;
  insert into public.order_payments (order_id, email, status, method, updated_at)
  values (new.order_id, new.email, 'unpaid', null, now())
  on conflict (order_id) do nothing;
  return new;
end
$fn$;
create or replace trigger orders_ensure_payment after insert on public."Orders" for each row execute function public.ensure_order_payment();
