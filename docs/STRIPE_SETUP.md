# Card and bank payments (Stripe)

How money moves: a customer confirms an order and picks **Card ($165)** or **Zelle or cash
($160)**. Card opens Stripe Checkout; Stripe tells the site when the payment is in (a webhook), which
marks the order paid and sends the confirmation. Zelle and cash orders are **saved, not confirmed**:
the customer gets an "order received" email with the payment instructions, the order sits in the
amber "Awaiting payment" box on This Week (not counted for the kitchen, left off the packing and
chef documents), and your **Mark paid** confirms it and sends the confirmation email. Nothing is
confirmed until it's paid. An hourly reminder emails anyone still unpaid after an hour, once. (Bank debit through Stripe is built
but not offered to customers; it can be switched on later by adding the tile back.)

## Netlify environment variables

Project configuration → Environment variables. Never commit these. On the free Netlify plan leave
"Contains secret values" unticked (ticking it locks the scopes behind a paid plan); choose "All scopes"
and "Same value for all deploy contexts". After adding or editing a variable, redeploy (Deploys →
Trigger deploy, or push any commit to main) so the functions pick it up. `PAYMENT_INSTRUCTIONS` is
the one customers read; it can be changed any time the same way.

| Variable | Where it comes from |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys. `sk_test_…` while testing, `sk_live_…` to go live. |
| `STRIPE_WEBHOOK_SECRET` | Stripe → Developers → Webhooks → the endpoint below → Signing secret (`whsec_…`). One per mode (test and live). |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project settings → API → `service_role`. Lets the webhook (which has no customer session) record the payment and send the emails. Keep it secret: it bypasses row security. |
| `PAYMENT_INSTRUCTIONS` | Plain text put into the confirmation email for Zelle/cash orders, e.g. `Zelle to 917-555-0100 (Dinner with Charles), or cash at the door`. |

Already set from before: `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `ADMIN_NOTIFY_EMAIL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY`.

## Stripe dashboard

1. **Webhook endpoint** (Developers → Webhooks → Add endpoint):
   `https://dinnerwithcharles.com/.netlify/functions/stripe-webhook`
   Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
2. **Public details**: business name "Dinner with Charles", statement descriptor like `DINNER W CHARLES`.
3. **Apple Pay / Google Pay** are on by default for Checkout on the stripe.com domain.

## Testing in test mode

With the test keys in Netlify and the test-mode webhook pointing at the site:

- Card: use `4242 4242 4242 4242`, any future expiry, any CVC. The order should turn **Paid · card**
  on This Week within a few seconds and the confirmation email should arrive.
- Failure: card `4000 0000 0000 0002` is declined on Stripe's page; the order stays saved and the
  customer sees Pay now in Order History.

## Going live

Swap the two Stripe keys for their live versions, add a live-mode webhook endpoint (same URL and
events) and its signing secret, and redeploy. Nothing else changes.

## Sales tax (from December 7, 2026)

The site adds NY sales tax itself (NYC rate, 8.875%, on food plus delivery) to every order
delivered on or after December 7, 2026 (`TAX_STARTS`): the review screen, the emails, the admin totals and the
Stripe Checkout page all show the same "NY sales tax" line, whether the customer pays by card or
Zelle. The rate and start date live in `src/lib/pricing.js` (`TAX_RATE`, `TAX_STARTS`). Stripe Tax
is not used, so there is nothing to switch on in Stripe; register for the NY Certificate of
Authority before January and file from the order totals.

## Gift packages (/gift)

The gift page saves the request to `gift_requests` and opens Stripe Checkout for the package at the
card price (no discounting; the holiday promotion is switched off in `src/lib/gift.js`), plus a flat $10 a week for delivery anywhere in Manhattan, plus
NY sales tax on each delivery week from the tax start date. The same webhook marks the request paid, emails info@ and
the buyer, and the Gifts tab shows it as Paid. If the buyer gave the recipient's email, "Create
their account and send the welcome" on the Gifts tab (gift-welcome function) makes their sign-in,
fills their profile from the gift, puts one full week's price per week bought on as credit, and
emails them a welcome with a set-your-password link; on first sign-in the app asks them to check
their allergies and tastes (users.intake_pending). Without an email, link an existing approved
account with the picker instead. Their weekly orders draw the credit down and confirm with nothing
to pay. Set their messenger fee to $0 on their customer card while the gift runs. A buyer who backs out of Stripe lands on /gift?pay=…
with a Finish payment button; their request shows as "Not paid" on the Gifts tab.

## Zelle receipts, matched automatically

Chase emails info@ for every Zelle received. The Gmail script in `docs/zelle-forwarder.gs` (set up once
at script.google.com, runs every 10 minutes) posts each one to the zelle-received function with a
shared secret (`ZELLE_WEBHOOK_SECRET` in Netlify and in the script). The function finds the one order
waiting on Zelle or cash that fits, by the account name in the memo or the sender's name plus the
amount, marks it paid and sends the confirmation. A receipt it can't place shows on This Week under
"Zelle received, not yet matched", where you pick the order (or set it aside). Every receipt is kept
in `zelle_receipts`, once per Chase transaction number.

## For the accountant: pre-tax and tax on every payment

Every payment is saved with its split (`order_payments.pretax_cents` / `tax_cents`, and the same on
`gift_requests`), whoever records it: the card checkout, the Stripe webhook, the Zelle matcher or Mark
paid in the admin. Orders → **Payments CSV (for the books)** downloads one line per payment received
(weekly orders and gifts) with Paid on, Method, Pre-tax, Sales tax, Total and the Stripe payment ID,
plus a totals row. The same numbers are stamped on each Stripe charge as metadata
(`pretax_cents`, `tax_cents`, `food_cents`, `delivery_cents`), so Stripe's Payments export carries
them too and the two can be reconciled. Payments from before December 7, 2026 are pre-tax only.

## If a card payment doesn't show as paid

The webhook is Stripe's push; the site also pulls. When a customer comes back from Stripe, and once
per visit for any card order still showing unpaid, the site calls the payment-sync function, which
asks Stripe for the Checkout session and finishes the order the same way the webhook would (marks it
paid, sends the confirmation). So a webhook delivery that failed (wrong signing secret, outage) fixes
itself the next time the customer or the admin opens the site. Stripe also retries failed deliveries
for three days; a working `STRIPE_WEBHOOK_SECRET` is still the first thing to check.
