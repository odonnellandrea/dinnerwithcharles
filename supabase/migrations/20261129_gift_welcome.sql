-- A paid gift becomes the recipient's account in one tap (gift-welcome function): the buyer may give
-- the recipient's email, and the new account is asked to check its allergies and tastes on first
-- sign-in. Applied live on 2026-11-29; kept so a fresh database matches.
alter table public.gift_requests add column if not exists recipient_email text;
alter table public.users add column if not exists intake_pending boolean not null default false;
