import { createClient } from '@supabase/supabase-js'
import { priceOrder, pricingFor, deliveryFeeFor, paymentSnapshot, holidayPackageApplies } from '../../src/lib/pricing.js'
import { isAdminEmail } from '../../src/lib/admins.js'
import { priceStoredOrder } from '../lib/orderPrice.js'

// Admin only. Places an order for a customer, recorded as the customer's order but marked as placed by the admin
// (Orders.placed_by), rather than pretending to be the customer in the browser.
// POST with the admin's Supabase token: { customer_email, rows: [...order rows from the order screen], pay_by?: 'zelle'|'cash'|'card', send_email?: true }
// Each row: item_type, item_name, quantity, delivery_date, delivery_time_slot, special_notes, delivery_notes, total_order_price.
// The customer's name, email, order number, status and timestamp are set here; whatever the browser sends for those is ignored.
// Takes their discounts off the same way the app does, records the payment due, and (unless send_email is false) sends the
// usual confirmation to them.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_KEY
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const TYPES = new Set(['entree', 'salad', 'addon'])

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
  const email = String(payload?.customer_email || '').trim().toLowerCase()
  const input = Array.isArray(payload?.rows) ? payload.rows : []
  if (!email) return json(400, { error: 'customer_email is required' })
  if (!input.length) return json(400, { error: 'The order has no items' })

  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data: profile } = await admin.from('users').select('*').ilike('email', email).maybeSingle()
  if (!profile) return json(404, { error: 'No customer with that email' })
  if (profile.approval_status !== 'approved') return json(409, { error: 'That customer is not approved' })

  const deliveryDate = String(input[0].delivery_date || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) || input.some(r => r.delivery_date !== deliveryDate)) return json(400, { error: 'Every item needs the same delivery date' })
  if (input.some(r => !TYPES.has(r.item_type) || !r.item_name || !(Number(r.quantity) > 0))) return json(400, { error: 'An item is missing its type, name or quantity' })

  const { data: existing } = await admin.from('Orders').select('order_id').ilike('email', email).eq('delivery_date', deliveryDate).neq('status', 'cancelled').limit(1)
  if (existing?.length) return json(409, { error: 'They already have an order for that delivery date' })

  const orderId = `${email}-${Date.now()}`
  const now = new Date().toISOString()
  const name = profile.name || [profile.first_name, profile.last_name].filter(Boolean).join(' ') || email
  const rows = input.map(r => ({
    order_id: orderId, customer_name: name, email,
    item_type: r.item_type, item_name: String(r.item_name), quantity: Number(r.quantity),
    delivery_date: deliveryDate, delivery_time_slot: r.delivery_time_slot ?? null,
    special_notes: r.special_notes || '', delivery_notes: r.delivery_notes || '',
    total_order_price: Number(r.total_order_price) || 0,
    status: 'pending', created_at: now, placed_by: user.email
  }))
  let { error } = await admin.from('Orders').insert(rows)
  if (error && /delivery_notes/.test(error.message || '')) {
    ;({ error } = await admin.from('Orders').insert(rows.map(({ delivery_notes, ...o }) => ({ ...o, special_notes: [o.special_notes, delivery_notes && `Delivery: ${delivery_notes}`].filter(Boolean).join(' · ') }))))
  }
  if (error) return json(500, { error: 'Could not save the order: ' + error.message })

  // Their discounts, the same rules as an order they place themselves (run as the admin, who is allowed to)
  const { basePrice, complimentary } = pricingFor(profile)
  const count = (type) => rows.filter(r => r.item_type === type).reduce((n, r) => n + r.quantity, 0)
  const addOnsCost = rows.filter(r => r.item_type === 'addon').reduce((n, r) => n + r.total_order_price * r.quantity, 0)
  // The holiday package (2 entrées + 2 sides, $40 off) takes no codes or credit, and none is used up on it
  if (!complimentary && !holidayPackageApplies(deliveryDate, count('entree'), count('salad'))) {
    const subtotalCents = Math.round(priceOrder({ entreeCount: count('entree'), saladCount: count('salad'), addOnsCost, basePrice, deliveryDate }).subtotal * 100)
    const asAdmin = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
    const { error: redeemError } = await asAdmin.rpc('admin_redeem_discounts', { oid: orderId, subtotal_cents: subtotalCents })
    if (redeemError) console.error('Could not apply discounts to', orderId, redeemError)
  }

  // The payment due (a row already exists from the order trigger), with how they'll pay
  const method = ['zelle', 'cash', 'card'].includes(payload.pay_by) ? payload.pay_by : (profile.pay_by || 'zelle')
  const { data: existingPay } = await admin.from('order_payments').select('*').eq('order_id', orderId).maybeSingle()
  const priced = await priceStoredOrder(admin, orderId, existingPay)
  const due = priced ? priceOrder({ entreeCount: count('entree'), saladCount: count('salad'), addOnsCost, messengerFee: deliveryFeeFor(profile, existingPay), discount: priced.discount ?? 0, basePrice, complimentary, payBy: method, deliveryDate }) : null
  const note = `Placed by ${user.email} for the customer`
  if (due && !complimentary) {
    await admin.from('order_payments').upsert({ order_id: orderId, email, status: due.total <= 0 ? 'paid' : 'unpaid', method, amount_cents: Math.round(due.total * 100), ...paymentSnapshot(due), note, updated_at: now })
  } else {
    await admin.from('order_payments').update({ note }).eq('order_id', orderId)
  }

  let emailed = false
  if (payload.send_email !== false) {
    try {
      const siteUrl = process.env.URL || new URL(req.url).origin
      const res = await fetch(`${siteUrl}/.netlify/functions/send-email`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ type: 'order_confirmation', order_id: orderId, pay_by: method }) })
      emailed = res.ok
    } catch (err) { console.error('Confirmation email failed:', err) }
  }
  return json(200, { order_id: orderId, placed_by: user.email, emailed })
}
