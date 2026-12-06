import { priceOrder, deliveryFeeFor, pricingFor } from '../../src/lib/pricing.js'

// What a saved order costs right now (tax included), from its rows, the customer's profile, any
// discounts taken off it and any delivery fee fixed on its payment row. Used when a payment row has
// no amount yet (an order saved but never paid or priced). Returns the priceOrder() result, or null
// when the order isn't found. `admin` is a service-role Supabase client.
export async function priceStoredOrder(admin, orderId, payRow) {
  const { data: rows } = await admin.from('Orders').select('*').eq('order_id', orderId)
  const live = (rows || []).filter(r => r.status !== 'cancelled')
  if (!live.length) return null
  const { data: profile } = await admin.from('users').select('*').ilike('email', live[0].email).maybeSingle()
  const { data: discounts } = await admin.from('order_discounts').select('amount_cents').eq('order_id', orderId)
  const discount = (discounts || []).reduce((n, d) => n + Number(d.amount_cents || 0), 0) / 100
  const count = (type) => live.filter(r => r.item_type === type).reduce((n, r) => n + Number(r.quantity || 0), 0)
  const addOnsCost = live.filter(r => r.item_type === 'addon').reduce((n, r) => n + Number(r.total_order_price || 0) * Number(r.quantity || 0), 0)
  const { basePrice, complimentary } = pricingFor(profile)
  return priceOrder({ entreeCount: count('entree'), saladCount: count('salad'), addOnsCost, messengerFee: deliveryFeeFor(profile, payRow), discount, basePrice, complimentary, payBy: payRow?.method || null, deliveryDate: live[0].delivery_date })
}
