-- Gift page, second pass: the occasion is the buyer's own choice (optional), packages are 2, 3 or 4
-- weeks, and each request records the utm_* parameters from the ad link for the A/B test.
-- Already applied live on 2026-11-28; kept so a fresh database matches.
alter table public.gift_requests drop constraint if exists gift_requests_occasion_check;
alter table public.gift_requests alter column occasion drop not null;
alter table public.gift_requests alter column occasion drop default;
alter table public.gift_requests drop constraint if exists gift_requests_package_weeks_check;
alter table public.gift_requests add constraint gift_requests_package_weeks_check check (package_weeks in (1, 2, 3, 4));
alter table public.gift_requests add column if not exists utm_source text;
alter table public.gift_requests add column if not exists utm_medium text;
alter table public.gift_requests add column if not exists utm_campaign text;
alter table public.gift_requests add column if not exists utm_content text;
