import Stripe from 'stripe'
import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { sendOrderEmails } from '../lib/orderEmails.js'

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
  const orderId = session.metadata?.order_id || session.client_reference_id
  if (!orderId) return json(200, { ignored: 'no order on the session' })
  const method = session.metadata?.pay_by === 'bank' ? 'bank' : 'card'
  const email = session.customer_email || session.customer_details?.email || session.metadata?.email || ''

  // What the payment is now: paid, still processing (a bank debit that has started), or failed
  let status
  if (event.type === 'checkout.session.async_payment_failed') status = 'unpaid'
  else status = session.payment_status === 'paid' ? 'paid' : 'processing'

  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data: before } = await admin.from('order_payments').select('status').eq('order_id', orderId).maybeSingle()
  const row = {
    order_id: orderId, email, status, method,
    amount_cents: session.amount_total ?? null,
    paid_at: status === 'paid' ? new Date().toISOString() : null,
    stripe_session_id: session.id,
    stripe_payment_intent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null,
    note: status === 'unpaid' ? 'Bank payment failed' : '',
    updated_at: new Date().toISOString()
  }
  const { error: upsertError } = await admin.from('order_payments').upsert(row, { onConflict: 'order_id' })
  if (upsertError) { console.error('order_payments upsert failed:', upsertError); return json(500, { error: upsertError.message }) }

  // One confirmation per order: when it first becomes paid or processing. A later "paid" after
  // "processing" (the bank debit settling) is recorded quietly.
  const wasUnderway = before?.status === 'paid' || before?.status === 'processing'
  let emailed = false
  if ((status === 'paid' || status === 'processing') && !wasUnderway && process.env.RESEND_API_KEY) {
    try {
      const siteUrl = process.env.URL || new URL(req.url).origin
      await sendOrderEmails({ supabase: admin, resend: new Resend(process.env.RESEND_API_KEY), orderId, siteUrl, payment: { method, status } })
      emailed = true
    } catch (err) { console.error('Order emails failed:', err) }
  }
  return json(200, { order_id: orderId, status, method, emailed })
}
