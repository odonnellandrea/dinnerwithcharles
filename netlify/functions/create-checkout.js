import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { priceOrder, messengerFeeFor, pricingFor, TAX_LABEL, paymentSnapshot } from '../../src/lib/pricing.js'

// POST /.netlify/functions/create-checkout  { order_id, pay_by: 'card' | 'bank' }
// With the customer's Supabase token. Prices the order they just placed (card costs the card price),
// opens a Stripe Checkout session for it, records the pending payment, and returns the URL to send
// them to. The webhook marks the order paid when Stripe says so.
//
// Netlify env: STRIPE_SECRET_KEY (required), SUPABASE_SERVICE_ROLE_KEY (to record the pending payment).
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_KEY
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const longDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  if (!process.env.STRIPE_SECRET_KEY) return json(500, { error: 'Card payments are not set up yet (STRIPE_SECRET_KEY is missing)' })

  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return json(401, { error: 'Not signed in' })
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } })
  const { data: { user } = {}, error: authError } = await supabase.auth.getUser(token)
  if (authError || !user) return json(401, { error: 'Invalid session' })

  let payload
  try { payload = await req.json() } catch { return json(400, { error: 'Invalid JSON' }) }
  const orderId = payload?.order_id
  const payBy = payload?.pay_by === 'bank' ? 'bank' : 'card'
  if (!orderId) return json(400, { error: 'order_id is required' })

  // Only the customer's own order (RLS also enforces it), and only while it's open
  const { data: rows, error: ordersError } = await supabase.from('Orders').select('*').eq('order_id', orderId)
  if (ordersError) return json(500, { error: ordersError.message })
  if (!rows?.length) return json(404, { error: 'Order not found' })
  if (rows[0].email.toLowerCase() !== user.email.toLowerCase()) return json(403, { error: 'Not your order' })
  if (rows.some(r => r.status === 'cancelled')) return json(409, { error: 'This order was cancelled' })

  const { data: profile } = await supabase.from('users').select('*').eq('id', user.id).maybeSingle()
  const { data: discounts } = await supabase.from('order_discounts').select('amount_cents').eq('order_id', orderId)
  const discount = (discounts || []).reduce((n, d) => n + Number(d.amount_cents || 0), 0) / 100
  const count = (type) => rows.filter(r => r.item_type === type).reduce((n, r) => n + Number(r.quantity || 0), 0)
  const addOnsCost = rows.filter(r => r.item_type === 'addon').reduce((n, r) => n + Number(r.total_order_price || 0) * Number(r.quantity || 0), 0)
  const { basePrice, complimentary } = pricingFor(profile)
  const price = priceOrder({ entreeCount: count('entree'), saladCount: count('salad'), addOnsCost, messengerFee: messengerFeeFor(profile), discount, basePrice, complimentary, payBy, deliveryDate: rows[0].delivery_date })
  if (complimentary || price.total <= 0) return json(409, { error: 'There is nothing to pay on this order' })

  const siteUrl = process.env.URL || new URL(req.url).origin
  const foodCents = Math.round((price.subtotal - price.discount) * 100)
  const courierCents = Math.round(price.messengerFee * 100)
  const taxCents = Math.round(price.tax * 100)
  const delivery = rows[0].delivery_date
  const moneyMeta = { food_cents: String(foodCents), delivery_cents: String(courierCents), tax_cents: String(taxCents), pretax_cents: String(foodCents + courierCents) }
  const summary = [plural(count('entree'), 'entrée'), plural(count('salad'), 'side'), count('addon') ? plural(count('addon'), 'add-on') : ''].filter(Boolean).join(', ')

  // Remember that this order is waiting on a card or bank payment BEFORE asking Stripe for a page:
  // if Stripe refuses, the order still shows as awaiting payment with Pay now (and is reminded in
  // an hour) instead of silently sitting with no payment at all. The webhook or payment-sync
  // finishes it once the money is in.
  const admin = process.env.SUPABASE_SERVICE_ROLE_KEY ? createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }) : null
  if (admin) {
    const { data: existing } = await admin.from('order_payments').select('status').eq('order_id', orderId).maybeSingle()
    if (existing?.status === 'paid') return json(409, { error: 'This order is already paid' })
    const { error: payError } = await admin.from('order_payments').upsert({
      order_id: orderId, email: user.email, status: 'unpaid', method: payBy, amount_cents: Math.round(price.total * 100), ...paymentSnapshot(price),
      updated_at: new Date().toISOString()
    }, { onConflict: 'order_id' })
    if (payError) console.error('order_payments upsert failed:', payError)
  } else {
    console.warn('SUPABASE_SERVICE_ROLE_KEY is not set; the pending payment was not recorded')
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() })
  let session
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      allowed_payment_method_types: payBy === 'bank' ? ['us_bank_account'] : ['card'],
      ...(payBy === 'bank' ? { payment_method_options: { us_bank_account: { financial_connections: { permissions: ['payment_method'] }, verification_method: 'instant' } } } : {}),
      customer_email: user.email,
      customer_creation: 'always',
      client_reference_id: orderId,
      // pretax/tax ride on the charge so Stripe's own export breaks them out too
      metadata: { order_id: orderId, email: user.email, pay_by: payBy, delivery_date: delivery, ...moneyMeta },
      payment_intent_data: { metadata: { order_id: orderId, email: user.email, pay_by: payBy, delivery_date: delivery, ...moneyMeta } },
      line_items: [
        { quantity: 1, price_data: { currency: 'usd', unit_amount: foodCents, product_data: { name: `Dinner with Charles · delivery ${longDate(delivery)}`, description: `${summary}${price.discount > 0 ? ` · referral discount applied` : ''}` } } },
        ...(courierCents > 0 ? [{ quantity: 1, price_data: { currency: 'usd', unit_amount: courierCents, product_data: { name: 'Messenger delivery (at cost)' } } }] : []),
        ...(taxCents > 0 ? [{ quantity: 1, price_data: { currency: 'usd', unit_amount: taxCents, product_data: { name: TAX_LABEL } } }] : [])
      ],
      success_url: `${siteUrl}/?paid=${encodeURIComponent(orderId)}`,
      cancel_url: `${siteUrl}/?pay=${encodeURIComponent(orderId)}`
    })
  } catch (err) {
    console.error('Stripe session failed:', err)
    // Keep the reason where the admin can read it (the email log), not only in Netlify's console
    if (admin) {
      await admin.rpc('log_email', { p_kind: 'card_checkout', p_email: user.email, p_subject: `Stripe refused: ${payBy}`, p_status: 'failed', p_resend_id: null, p_error: (err.message || String(err)).slice(0, 500), p_order_id: orderId, p_delivery_date: delivery }).then(() => {}, () => {})
    }
    return json(502, { error: 'Could not start the payment: ' + (err.message || 'Stripe refused') })
  }

  // The session id, so payment-sync can ask Stripe about this order later
  if (admin) {
    const { error: payError } = await admin.from('order_payments').update({ stripe_session_id: session.id, updated_at: new Date().toISOString() }).eq('order_id', orderId)
    if (payError) console.error('order_payments update failed:', payError)
  }
  // The customer's remembered choice for next time; their own row, so their token may update it
  await supabase.from('users').update({ pay_by: payBy }).eq('id', user.id)

  return json(200, { url: session.url, id: session.id, total: price.total })
}
