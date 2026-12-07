import Stripe from 'stripe'
import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { deliveryChargeQuote, TAX_LABEL } from '../../src/lib/pricing.js'
import { isAdminEmail } from '../../src/lib/admins.js'
import { settleChargeFromSession } from '../lib/settleCharge.js'
import { deliveryChargeEmail } from '../emails/templates.js'

// Admin only. A separate charge for a delivery's Uber/courier cost, for customers who didn't pay it in advance.
// POST with the admin's Supabase token:
//   { action: 'create', order_id, amount_cents (cost before tax), kind?, note? }  -> saves the charge, opens a Stripe card page
//   { action: 'link',   charge_id }   -> a fresh card page for an unpaid charge (Stripe pages last 24 hours)
//   { action: 'sync',   charge_id }   -> asks Stripe whether it was paid; marks it paid if so
//   { action: 'email',  charge_id, to: 'customer' | 'me' }  -> emails the pay link ('me' = a test copy to the admin)
//   { action: 'void',   charge_id }
// Card total = cost + tax + the card processing fee, so after Stripe's cut you keep cost + tax.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_KEY
const EMAIL_FROM = process.env.EMAIL_FROM || 'Dinner with Charles <onboarding@resend.dev>'
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || 'info@dinnerwithcharles.com'
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const longDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
const LABEL = { uber: 'Uber delivery', delivery: 'Delivery fee', other: 'Delivery charge' }

async function openSession({ stripe, charge, siteUrl, admin }) {
  const q = deliveryChargeQuote(charge.pretax_cents, charge.delivery_date)
  const meta = { charge_id: charge.id, order_id: charge.order_id, email: charge.email || '', kind: charge.kind, pretax_cents: String(q.pretax_cents), tax_cents: String(q.tax_cents), fee_cents: String(q.fee_cents) }
  const when = charge.delivery_date ? ` · ${longDate(charge.delivery_date)}` : ''
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    allowed_payment_method_types: ['card'],
    ...(charge.email ? { customer_email: charge.email } : {}),
    client_reference_id: charge.id,
    metadata: meta,
    payment_intent_data: { metadata: meta },
    expires_at: Math.floor(Date.now() / 1000) + 23 * 3600,
    line_items: [
      { quantity: 1, price_data: { currency: 'usd', unit_amount: q.pretax_cents, product_data: { name: `${LABEL[charge.kind] || LABEL.other}${when}` } } },
      ...(q.tax_cents > 0 ? [{ quantity: 1, price_data: { currency: 'usd', unit_amount: q.tax_cents, product_data: { name: TAX_LABEL } } }] : []),
      { quantity: 1, price_data: { currency: 'usd', unit_amount: q.fee_cents, product_data: { name: 'Card processing fee' } } }
    ],
    success_url: `${siteUrl}/?charge_paid=1`,
    cancel_url: `${siteUrl}/`
  })
  await admin.from('order_charges').update({ stripe_session_id: session.id, pay_url: session.url, tax_cents: q.tax_cents, fee_cents: q.fee_cents }).eq('id', charge.id)
  return { ...charge, stripe_session_id: session.id, pay_url: session.url, tax_cents: q.tax_cents, fee_cents: q.fee_cents }
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return json(500, { error: 'Missing SUPABASE_SERVICE_ROLE_KEY' })
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return json(401, { error: 'Not signed in' })
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } })
  const { data: { user } = {}, error: authError } = await supabase.auth.getUser(token)
  if (authError || !user) return json(401, { error: 'Invalid session' })
  if (!isAdminEmail(user.email)) return json(403, { error: 'Admins only' })

  let payload
  try { payload = await req.json() } catch { return json(400, { error: 'Invalid JSON' }) }
  const action = payload?.action || 'create'
  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const siteUrl = process.env.URL || new URL(req.url).origin
  const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() }) : null

  if (action === 'create') {
    const orderId = String(payload.order_id || '').trim()
    const pretax = Math.round(Number(payload.amount_cents))
    if (!orderId) return json(400, { error: 'order_id is required' })
    if (!Number.isFinite(pretax) || pretax <= 0 || pretax > 50000) return json(400, { error: 'Enter the cost as dollars, between $0.01 and $500' })
    const { data: rows } = await admin.from('Orders').select('email, customer_name, delivery_date').eq('order_id', orderId).limit(1)
    if (!rows?.length) return json(404, { error: 'Order not found' })
    const kind = ['uber', 'delivery', 'other'].includes(payload.kind) ? payload.kind : 'uber'
    const q = deliveryChargeQuote(pretax, rows[0].delivery_date)
    const { data: charge, error } = await admin.from('order_charges').insert({
      order_id: orderId, email: rows[0].email, customer_name: rows[0].customer_name, kind, note: String(payload.note || '').slice(0, 300) || null,
      delivery_date: rows[0].delivery_date, pretax_cents: q.pretax_cents, tax_cents: q.tax_cents, fee_cents: q.fee_cents
    }).select().single()
    if (error) return json(500, { error: error.message })
    if (!stripe) return json(200, { charge, warning: 'Card link not made: STRIPE_SECRET_KEY is missing. Zelle or cash still works.' })
    try { return json(200, { charge: await openSession({ stripe, charge, siteUrl, admin }) }) }
    catch (err) { return json(200, { charge, warning: 'Saved, but Stripe refused the card link: ' + (err.message || 'unknown') }) }
  }

  const { data: charge } = await admin.from('order_charges').select('*').eq('id', String(payload.charge_id || '')).maybeSingle()
  if (!charge) return json(404, { error: 'Charge not found' })

  if (action === 'void') {
    if (charge.status === 'paid') return json(409, { error: 'Already paid. Refund it in Stripe instead.' })
    const { error } = await admin.from('order_charges').update({ status: 'void' }).eq('id', charge.id)
    if (error) return json(500, { error: error.message })
    if (stripe && charge.stripe_session_id) await stripe.checkout.sessions.expire(charge.stripe_session_id).catch(() => {})
    return json(200, { charge: { ...charge, status: 'void' } })
  }

  if (action === 'link') {
    if (charge.status !== 'unpaid') return json(409, { error: `This charge is ${charge.status}` })
    if (!stripe) return json(500, { error: 'STRIPE_SECRET_KEY is missing' })
    try { return json(200, { charge: await openSession({ stripe, charge, siteUrl, admin }) }) } catch (err) { return json(502, { error: 'Stripe: ' + err.message }) }
  }

  if (action === 'sync') {
    if (charge.status === 'paid' || !charge.stripe_session_id || !stripe) return json(200, { charge, unchanged: true })
    let session
    try { session = await stripe.checkout.sessions.retrieve(charge.stripe_session_id) } catch (err) { return json(502, { error: 'Stripe: ' + err.message }) }
    if (session.status !== 'complete') return json(200, { charge, unchanged: true, reason: `session ${session.status}` })
    try { await settleChargeFromSession({ admin, session }) } catch (err) { return json(500, { error: err.message }) }
    const { data: fresh } = await admin.from('order_charges').select('*').eq('id', charge.id).maybeSingle()
    return json(200, { charge: fresh })
  }

  if (action === 'email') {
    if (!process.env.RESEND_API_KEY) return json(500, { error: 'RESEND_API_KEY is missing' })
    if (charge.status !== 'unpaid') return json(409, { error: `This charge is ${charge.status}` })
    const to = payload.to === 'me' ? user.email : charge.email
    if (!to) return json(400, { error: 'No email address on this order' })
    const q = deliveryChargeQuote(charge.pretax_cents, charge.delivery_date)
    const message = deliveryChargeEmail({ charge, siteUrl, zelleTotal: q.zelle_total_cents / 100, cardTotal: q.card_total_cents / 100, instructions: process.env.PAYMENT_INSTRUCTIONS || '' })
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: EMAIL_FROM, to, replyTo: EMAIL_REPLY_TO, subject: (payload.to === 'me' ? '[Test] ' : '') + message.subject, html: message.html })
    if (error) return json(502, { error: error.message || 'Email failed' })
    return json(200, { sent_to: to })
  }

  return json(400, { error: 'Unknown action' })
}
