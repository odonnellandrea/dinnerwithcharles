import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { giftTotal, giftDateLabel, GIFT_DELIVERY_PER_WEEK } from '../../src/lib/gift.js'
import { TAX_LABEL } from '../../src/lib/pricing.js'

// POST /.netlify/functions/gift-checkout  { id }
// From the gift page right after a request is saved (or from its "Pay now" if the first attempt was
// abandoned). No sign-in: the page made the id itself, and only an unpaid request from the last
// seven days can be paid for. Prices the package, opens Stripe Checkout, remembers the session on the
// request, and returns the URL. The stripe-webhook marks it paid and sends the emails.
//
// Netlify env: STRIPE_SECRET_KEY, SUPABASE_SERVICE_ROLE_KEY (the visitor can't read their own row).
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const missing = ['STRIPE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'].filter(k => !process.env[k])
  if (missing.length) return json(500, { error: `Card payments are not set up yet (${missing.join(', ')} missing)` })
  let payload
  try { payload = await req.json() } catch { return json(400, { error: 'Invalid JSON' }) }
  const id = payload?.id
  if (!UUID.test(id || '')) return json(400, { error: 'id is required' })

  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data: r, error } = await admin.from('gift_requests').select('*').eq('id', id).maybeSingle()
  if (error) return json(500, { error: error.message })
  if (!r) return json(404, { error: 'Request not found' })
  if (r.status === 'paid') return json(409, { error: 'This gift is already paid for' })
  if (r.status === 'declined') return json(409, { error: 'This request is closed' })
  if (Date.parse(r.created_at) < Date.now() - 7 * 24 * 60 * 60 * 1000) return json(410, { error: 'This request has expired. Please send it again.' })

  const price = giftTotal(r.package_weeks, r.first_delivery, Number(r.promo_savings) || 0)
  // pretax/tax ride on the charge so Stripe's own export breaks them out too
  const moneyMeta = { food_cents: String(Math.round(price.subtotal * 100)), delivery_cents: String(Math.round(price.delivery * 100)), tax_cents: String(Math.round(price.tax * 100)), pretax_cents: String(Math.round((price.subtotal + price.delivery) * 100)) }
  const siteUrl = process.env.URL || new URL(req.url).origin
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() })
  let session
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      allowed_payment_method_types: ['card'],
      customer_email: r.buyer_email,
      customer_creation: 'always',
      client_reference_id: `gift:${r.id}`,
      metadata: { gift_request_id: r.id, email: r.buyer_email, recipient: r.recipient_name, ...moneyMeta },
      payment_intent_data: { metadata: { gift_request_id: r.id, email: r.buyer_email, recipient: r.recipient_name, ...moneyMeta } },
      line_items: [
        { quantity: 1, price_data: { currency: 'usd', unit_amount: Math.round(price.subtotal * 100), product_data: {
          name: `Gift: ${r.package_weeks}-week package for ${r.recipient_name}`,
          description: `${r.package_weeks} Monday deliveries of 3 entrées and 2 sides, from ${giftDateLabel(r.first_delivery)}${price.savings > 0 ? ` · holiday savings $${price.savings} applied` : ''}`
        } } },
        { quantity: r.package_weeks, price_data: { currency: 'usd', unit_amount: GIFT_DELIVERY_PER_WEEK * 100, product_data: { name: 'Delivery, anywhere in Manhattan', description: 'Per week' } } },
        ...(price.tax > 0 ? [{ quantity: 1, price_data: { currency: 'usd', unit_amount: Math.round(price.tax * 100), product_data: { name: TAX_LABEL } } }] : [])
      ],
      success_url: `${siteUrl}/gift?paid=${encodeURIComponent(r.id)}`,
      cancel_url: `${siteUrl}/gift?pay=${encodeURIComponent(r.id)}`
    })
  } catch (err) {
    console.error('Stripe session failed:', err)
    return json(502, { error: 'Could not start the payment: ' + (err.message || 'Stripe refused') })
  }

  const { error: saveError } = await admin.from('gift_requests').update({ stripe_session_id: session.id, amount_cents: Math.round(price.total * 100) }).eq('id', r.id)
  if (saveError) console.error('gift_requests update failed:', saveError)
  return json(200, { url: session.url, id: session.id, total: price.total })
}
