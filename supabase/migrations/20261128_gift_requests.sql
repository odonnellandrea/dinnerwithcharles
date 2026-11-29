-- Gift requests from dinnerwithcharles.com/gift (the holiday promotion landing page).
-- Anyone on the site may send one; only the admin may read or update them. The page emails the
-- admin and the buyer through the notify-gift function, which uses claim_gift_notice below to read
-- the one fresh row it was told about (the visitor has no session, so it can't read its own row).

create table if not exists public.gift_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'contacted', 'confirmed', 'declined')),
  occasion text,                                        -- optional: New baby, Expecting, A busy season, A difficult time, Just because, Other
  package_weeks integer not null check (package_weeks in (1, 2, 3, 4)),
  promo_savings numeric(8,2) not null default 0,       -- the holiday savings in force when they asked (0 after the offer ends)
  buyer_name text not null,
  buyer_email text not null,
  buyer_phone text not null,
  recipient_name text not null,
  recipient_address text not null,
  recipient_apartment text,
  recipient_building_notes text,                        -- doorman, floor, how to get in
  recipient_phone text not null,
  allergies text not null default '',                   -- allergies and dietary needs of the recipient's household
  first_delivery date not null,                         -- a Monday
  gift_note text,                                       -- for the gift card
  anything_else text,
  admin_note text,
  admin_notified_at timestamptz,
  -- which ad brought them (utm_* on the link), for the A/B test
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text
);
create index if not exists gift_requests_created on public.gift_requests (created_at desc);

alter table public.gift_requests enable row level security;

-- Visitors (no account) may add a request and nothing else. The admin may read and update.
revoke all on public.gift_requests from anon, authenticated;
grant insert on public.gift_requests to anon, authenticated;
grant select, update on public.gift_requests to authenticated;

drop policy if exists gift_requests_insert on public.gift_requests;
create policy gift_requests_insert on public.gift_requests
  for insert to anon, authenticated with check (true);
drop policy if exists gift_requests_admin_select on public.gift_requests;
create policy gift_requests_admin_select on public.gift_requests
  for select to authenticated using (public.is_admin());
drop policy if exists gift_requests_admin_update on public.gift_requests;
create policy gift_requests_admin_update on public.gift_requests
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Releases one request's details to the notify-gift function, once, within 15 minutes of it being
-- made. The page generates the id itself and hands it over, so a guessed id gets nothing.
create or replace function public.claim_gift_notice(gid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.gift_requests%rowtype;
begin
  select * into r from public.gift_requests where id = gid for update;
  if not found or r.created_at < now() - interval '15 minutes' or r.admin_notified_at is not null then
    return null;
  end if;
  update public.gift_requests set admin_notified_at = now() where id = gid;
  return to_jsonb(r) - 'admin_notified_at' - 'admin_note';
end
$$;
revoke all on function public.claim_gift_notice(uuid) from public;
grant execute on function public.claim_gift_notice(uuid) to anon, authenticated;
