-- Loyalty codes: a personal code for an existing customer, tied to their account, that takes a set
-- amount off every order for as long as it's active. Created on the admin Codes tab. The customer
-- types it once in the "Have a code?" box at checkout; it then applies to each order automatically.
-- Applied live on 2026-11-29; kept so a fresh database matches.

alter table public.referral_codes drop constraint if exists referral_codes_kind_check;
alter table public.referral_codes add constraint referral_codes_kind_check
  check (kind in ('referral', 'promo', 'business', 'loyalty'));
alter table public.referral_codes add column if not exists for_email text;                       -- loyalty: the one account that may use it
alter table public.referral_codes add column if not exists per_order_discount_cents integer not null default 0 check (per_order_discount_cents >= 0);
alter table public.users add column if not exists loyalty_code text;
alter table public.order_discounts drop constraint if exists order_discounts_kind_check;
alter table public.order_discounts add constraint order_discounts_kind_check
  check (kind in ('new_customer', 'credit', 'loyalty'));

-- The loyalty code on an account, if it still applies
create or replace function public.my_loyalty_code(me text)
returns public.referral_codes
language sql
stable
security definer
set search_path = public
as $$
  select rc.* from public.users u
  join public.referral_codes rc on upper(rc.code) = upper(u.loyalty_code)
  where lower(u.email) = me and rc.kind = 'loyalty' and rc.active
    and lower(rc.for_email) = me and (rc.expires_at is null or rc.expires_at > now())
  limit 1
$$;
revoke all on function public.my_loyalty_code(text) from public;

-- A loyalty code is never a join code
create or replace function public.check_referral_code(c text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.referral_codes%rowtype;
  used integer;
begin
  select * into r from public.referral_codes where upper(code) = upper(trim(coalesce(c, '')));
  if not found or not r.active or r.kind = 'loyalty' or (r.expires_at is not null and r.expires_at < now()) then
    return jsonb_build_object('valid', false);
  end if;
  select count(*) into used from public.users where upper(referral_code) = upper(r.code);
  if r.max_uses is not null and used >= r.max_uses then
    return jsonb_build_object('valid', false);
  end if;
  return jsonb_build_object('valid', true, 'discount_cents', r.new_customer_discount_cents, 'label', r.label);
end
$$;

create or replace function public.my_pending_discount()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_code text;
  new_cents integer := 0;
  credit integer := 0;
  loyal public.referral_codes;
begin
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

-- The checkout box: a loyalty code attaches to its own account; anything else is a join code as before
create or replace function public.attach_referral_code(c text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  r public.referral_codes%rowtype;
  used integer;
  current_code text;
begin
  if me = '' then return jsonb_build_object('ok', false, 'reason', 'not_signed_in'); end if;
  select * into r from public.referral_codes where upper(code) = upper(trim(coalesce(c, '')));
  if not found or not r.active or (r.expires_at is not null and r.expires_at < now()) then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if r.kind = 'loyalty' then
    if lower(coalesce(r.for_email, '')) <> me then
      return jsonb_build_object('ok', false, 'reason', 'not_yours');
    end if;
    update public.users set loyalty_code = r.code where lower(email) = me;
    return jsonb_build_object('ok', true, 'loyalty_cents', r.per_order_discount_cents, 'discount_cents', 0);
  end if;
  select referral_code into current_code from public.users where lower(email) = me limit 1;
  if coalesce(current_code, '') <> '' or exists (select 1 from public.order_discounts where lower(email) = me and kind = 'new_customer') then
    return jsonb_build_object('ok', false, 'reason', 'already_has_code');
  end if;
  if r.owner_email is not null and lower(r.owner_email) = me then
    return jsonb_build_object('ok', false, 'reason', 'own_code');
  end if;
  select count(*) into used from public.users where upper(referral_code) = upper(r.code);
  if r.max_uses is not null and used >= r.max_uses then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  update public.users set referral_code = r.code where lower(email) = me;
  return jsonb_build_object('ok', true, 'discount_cents', r.new_customer_discount_cents);
end
$$;

-- Taking the discounts off an order: join code first, then the loyalty code, then earned credit
create or replace function public.redeem_discounts(oid text, subtotal_cents integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  me text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_code text;
  rc public.referral_codes%rowtype;
  loyal public.referral_codes;
  remaining integer := greatest(coalesce(subtotal_cents, 0), 0);
  applied integer := 0;
  d integer;
  c record;
begin
  if me = '' then return 0; end if;
  if not exists (select 1 from public."Orders" where order_id = oid and lower(email) = me) then
    return 0;
  end if;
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
