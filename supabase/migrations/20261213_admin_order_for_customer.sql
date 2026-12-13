-- Lets the admin place an order on a customer's behalf (the dashboard's "Order for customer") and have it
-- get the same discounts the customer would. The customer-side functions work out "who" from the signed-in
-- person's email; these two take the customer's email instead, and only run for the admin.

create or replace function public.admin_pending_discount(addr text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  me text := lower(coalesce(addr, ''));
  v_code text;
  new_cents integer := 0;
  credit integer := 0;
  loyal public.referral_codes;
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  if me = '' then
    return jsonb_build_object('new_customer_cents', 0, 'credit_cents', 0, 'loyalty_cents', 0, 'loyalty_code', null, 'has_code', false);
  end if;
  select referral_code into v_code from public.users where lower(email) = me limit 1;
  if coalesce(v_code, '') <> ''
     and not exists (select 1 from public.order_discounts where lower(email) = me and kind = 'new_customer') then
    select new_customer_discount_cents into new_cents
      from public.referral_codes where upper(code) = upper(v_code) and active;
  end if;
  select coalesce(sum(amount_cents), 0) into credit
    from public.referral_credits where lower(owner_email) = me and spent_order_id is null;
  loyal := public.my_loyalty_code(me);
  return jsonb_build_object(
    'new_customer_cents', coalesce(new_cents, 0), 'credit_cents', credit,
    'loyalty_cents', coalesce(loyal.per_order_discount_cents, 0), 'loyalty_code', loyal.code,
    'has_code', coalesce(v_code, '') <> '' or loyal.code is not null);
end
$$;

-- Same as redeem_discounts, for the customer the order belongs to
create or replace function public.admin_redeem_discounts(oid text, subtotal_cents integer)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  me text;
  v_code text;
  rc public.referral_codes%rowtype;
  loyal public.referral_codes;
  remaining integer := greatest(coalesce(subtotal_cents, 0), 0);
  applied integer := 0;
  d integer;
  c record;
begin
  if not public.is_admin() then raise exception 'Admin only'; end if;
  select lower(email) into me from public."Orders" where order_id = oid limit 1;
  if me is null or me = '' then return 0; end if;
  select coalesce(sum(amount_cents), 0) into applied from public.order_discounts where order_id = oid;
  if applied > 0 then return applied; end if;

  select referral_code into v_code from public.users where lower(email) = me limit 1;
  if coalesce(v_code, '') <> '' then
    select * into rc from public.referral_codes where upper(code) = upper(v_code) and active;
    if found then
      if rc.new_customer_discount_cents > 0
         and not exists (select 1 from public.order_discounts where lower(email) = me and kind = 'new_customer') then
        d := least(rc.new_customer_discount_cents, remaining);
        if d > 0 then
          insert into public.order_discounts (order_id, email, kind, code, amount_cents) values (oid, me, 'new_customer', rc.code, d);
          remaining := remaining - d;
          applied := applied + d;
        end if;
      end if;
      if rc.owner_email is not null and rc.owner_credit_cents > 0 and lower(rc.owner_email) <> me
         and not exists (select 1 from public.referral_credits where lower(referred_email) = me) then
        insert into public.referral_credits (owner_email, amount_cents, source_code, referred_email, note)
        values (rc.owner_email, rc.owner_credit_cents, rc.code, me, 'Earned when ' || me || ' placed their first order');
      end if;
    end if;
  end if;

  loyal := public.my_loyalty_code(me);
  if loyal.code is not null and loyal.per_order_discount_cents > 0 then
    d := least(loyal.per_order_discount_cents, remaining);
    if d > 0 then
      insert into public.order_discounts (order_id, email, kind, code, amount_cents) values (oid, me, 'loyalty', loyal.code, d);
      remaining := remaining - d;
      applied := applied + d;
    end if;
  end if;

  for c in select * from public.referral_credits
            where lower(owner_email) = me and spent_order_id is null and referred_email is distinct from me
            order by created_at, id loop
    exit when remaining <= 0;
    if c.amount_cents <= remaining then
      update public.referral_credits set spent_order_id = oid where id = c.id;
      d := c.amount_cents;
    else
      update public.referral_credits set amount_cents = amount_cents - remaining where id = c.id;
      insert into public.referral_credits (owner_email, amount_cents, source_code, referred_email, note, spent_order_id)
      values (c.owner_email, remaining, c.source_code, c.referred_email, c.note, oid);
      d := remaining;
    end if;
    insert into public.order_discounts (order_id, email, kind, code, amount_cents) values (oid, me, 'credit', c.source_code, d);
    remaining := remaining - d;
    applied := applied + d;
  end loop;

  return applied;
end
$$;

revoke all on function public.admin_pending_discount(text) from public, anon;
revoke all on function public.admin_redeem_discounts(text, integer) from public, anon;
grant execute on function public.admin_pending_discount(text) to authenticated;
grant execute on function public.admin_redeem_discounts(text, integer) to authenticated;
