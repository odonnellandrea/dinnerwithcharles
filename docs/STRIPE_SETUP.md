# Card and bank payments (Stripe)

How money moves: a customer confirms an order, picks **Card ($165)**, **Bank transfer ($160)** or
**Zelle, Venmo or cash ($160)**. Card and bank open Stripe Checkout; Stripe tells the site when the
payment is in (a webhook), which marks the order paid and sends the confirmation. Zelle and cash
confirm straight away with payment instructions in the email, and you tap Mark paid when it lands.

## Netlify environment variables

Site configuration → Environment variables. Never commit these.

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
2. **Bank transfers**: Settings → Payment methods → turn on *ACH Direct Debit* (US bank account).
   Checkout uses instant verification through Financial Connections, so the customer logs into
   their bank once and pays with one tap afterwards.
3. **Public details**: business name "Dinner with Charles", statement descriptor like `DINNER W CHARLES`.
4. **Apple Pay / Google Pay** are on by default for Checkout on the stripe.com domain.

## Testing in test mode

With the test keys in Netlify and the test-mode webhook pointing at the site:

- Card: use `4242 4242 4242 4242`, any future expiry, any CVC. The order should turn **Paid · card**
  on This Week within a few seconds and the confirmation email should arrive.
- Bank: choose the test bank, account `000123456789`, routing `110000000`. The order shows
  **Bank transfer on its way**; Stripe settles test payments after a short delay and the pill
  changes to **Paid · bank** with no second email.
- Failure: card `4000 0000 0000 0002` is declined on Stripe's page; the order stays saved and the
  customer sees Pay now in Order History.

## Going live

Swap the two Stripe keys for their live versions, add a live-mode webhook endpoint (same URL and
events) and its signing secret, and redeploy. Nothing else changes.

## Sales tax (from January 1)

Stripe Tax does the New York calculation per order. Before January: register for the NY Certificate
of Authority, then in Stripe → Tax add New York as a registration with a January 1 start date. The
checkout code will then pass `automatic_tax: { enabled: true }` and mark the food line as prepared
food; that is a one-line change once the registration exists.
