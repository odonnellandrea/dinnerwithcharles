import Stripe from 'stripe'
import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { settleOrderFromSession, statusFromSession } from '../lib/settleOrder.js'
import { settleChargeFromSession } from '../lib/settleCharge.js'
import { giftRequestEmail, giftReceivedEmail } from '../emails/templates.js'

const EMAIL_FROM = process.env.EMAIL_FROM || 'Dinner with Charles <onboarding@resend.dev>'
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || 'info@dinnerwithcharles.com'
const NOTIFY_TO = process.env.ADMIN_NOTIFY_EMAIL || 'info@dinnerwithcharles.com'

// Stripe calls this when a Checkout payment finishes. It checks Stripe's signature, records the
// payment on the order (paid for cards, processing then paid for bank debits), and sends the
// order confirmation and the admin notice the first time the order is settled or underway.
//
// Netlify env: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (from the endpoint in the Stripe dashboard),
// SUPABASE_SERVICE_ROLE_KEY (Stripe has no customer token), RESEND_API_KEY.
// Stripe dashboard: endpoint https://dinnerwithcharles.com/.netlify/functions/stripe-webhook with the
// events checkout.session.completed, checkout.session.async_payment_succeeded and
// checkout.session.async_payment_failed.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const missing = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'].filter(k => !process.env[k])
  if (missing.length) return json(500, { error: `Missing ${missing.join(', ')}` })

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() })
  const body = await req.text()
  let event
  try {
    event = stripe.webhooks.constructEvent(body, req.headers.get('stripe-signature') || '', process.env.STRIPE_WEBHOOK_SECRET)
  } catch (err) {
    return json(400, { error: 'Bad signature: ' + err.message })
  }

  const handled = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed']
  if (!handled.includes(event.type)) return json(200, { ignored: event.type })

  const session = event.data.object
  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  // A delivery/Uber charge from the admin's Monday screen
  if (session.metadata?.charge_id) {
    try { return json(200, await settleChargeFromSession({ admin, session })) } catch (err) { console.error('charge settle failed:', err); return json(500, { error: err.message }) }
  }

  // A gift from /gift: mark the request paid and send the two emails, once
  // The pretax/tax split the checkout stamped on the session (cents, as strings)
  const metaCents = (k) => { const n = Number(session.metadata?.[k]); return Number.isFinite(n) && session.metadata?.[k] !== undefined ? Math.round(n) : null }
  const split = { pretax_cents: metaCents('pretax_cents'), tax_cents: metaCents('tax_cents') }
  const giftId = session.metadata?.gift_request_id
  if (giftId) {
    if (event.type === 'checkout.session.async_payment_failed' || session.payment_status !== 'paid') return json(200, { gift: giftId, ignored: 'not paid' })
    const { data: gift, error: giftError } = await admin.from('gift_requests').select('*').eq('id', giftId).maybeSingle()
    if (giftError) return json(500, { error: giftError.message })
    if (!gift) return json(200, { gift: giftId, ignored: 'no such request' })
    if (gift.status === 'paid' || gift.paid_at) return json(200, { gift: giftId, status: 'paid', emailed: false })
    const paidRow = {
      status: 'paid', paid_at: new Date().toISOString(), amount_cents: session.amount_total ?? gift.amount_cents, ...split,
      stripe_session_id: session.id, stripe_payment_intent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null,
      admin_notified_at: new Date().toISOString()
    }
    const { error: markError } = await admin.from('gift_requests').update(paidRow).eq('id', giftId)
    if (markError) { console.error('gift_requests update failed:', markError); return json(500, { error: markError.message }) }
    let emailed = false
    if (process.env.RESEND_API_KEY) {
      try {
        const siteUrl = process.env.URL || new URL(req.url).origin
        const resend = new Resend(process.env.RESEND_API_KEY)
        const paid = { amount: (paidRow.amount_cents || 0) / 100 }
        const toAdmin = giftRequestEmail({ request: { ...gift, ...paidRow }, siteUrl, paid })
        const toBuyer = giftReceivedEmail({ request: { ...gift, ...paidRow }, siteUrl, paid })
        const [a, b] = await Promise.all([
          resend.emails.send({ from: EMAIL_FROM, to: NOTIFY_TO, replyTo: gift.buyer_email, subject: toAdmin.subject, html: toAdmin.html }),
          resend.emails.send({ from: EMAIL_FROM, to: gift.buyer_email, replyTo: EMAIL_REPLY_TO, subject: toBuyer.subject, html: toBuyer.html })
        ])
        if (a.error) console.error('Gift admin email failed:', a.error)
        if (b.error) console.error('Gift buyer email failed:', b.error)
        emailed = !a.error || !b.error
      } catch (err) { console.error('Gift emails failed:', err) }
    }
    return json(200, { gift: giftId, status: 'paid', emailed })
  }

  // A weekly order: the shared settle step (payment-sync uses it too when the webhook was missed)
  try {
    const siteUrl = process.env.URL || new URL(req.url).origin
    const result = await settleOrderFromSession({ admin, session, status: statusFromSession(session, event.type === 'checkout.session.async_payment_failed'), siteUrl })
    return json(200, result)
  } catch (err) {
    console.error('order settle failed:', err)
    return json(500, { error: err.message })
  }
}
