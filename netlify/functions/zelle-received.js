import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { priceOrder, deliveryFeeFor, deliveryForReceived, pricingFor, paymentSnapshot } from '../../src/lib/pricing.js'
import { sendOrderEmails } from '../lib/orderEmails.js'
import { matchReceipt, parseChaseZelle } from '../lib/zelleMatch.js'

// POST /.netlify/functions/zelle-received  with header x-zelle-secret: <ZELLE_WEBHOOK_SECRET>
// Body: { sender, amount_cents, memo, transaction, sent_on }  (or { text } of the Chase email, which is parsed here)
// Called by the Gmail script in docs/zelle-forwarder.gs for every "You received money with Zelle" email.
// Finds the one order waiting on Zelle or cash that fits (name in the memo or sender, and the
// amount), marks it paid, and sends the confirmation. Anything it can't place is kept in
// zelle_receipts for the admin to match by hand on This Week. Each transaction is handled once.
//
// Netlify env: ZELLE_WEBHOOK_SECRET (the same value lives in the Gmail script), SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const missing = ['ZELLE_WEBHOOK_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'].filter(k => !process.env[k])
  if (missing.length) return json(500, { error: `Missing ${missing.join(', ')}` })
  if ((req.headers.get('x-zelle-secret') || '') !== process.env.ZELLE_WEBHOOK_SECRET) return json(401, { error: 'Bad secret' })

  let payload
  try { payload = await req.json() } catch { return json(400, { error: 'Invalid JSON' }) }
  const receipt = payload?.text ? parseChaseZelle(payload.text) : {
    sender: String(payload?.sender || '').trim(), amount_cents: Number(payload?.amount_cents) || null,
    memo: String(payload?.memo || '').trim(), transaction: String(payload?.transaction || '').trim(), sent_on: String(payload?.sent_on || '').trim()
  }
  if (!receipt.sender || !receipt.amount_cents) return json(400, { error: 'Could not read the sender and amount', receipt })
  if (!receipt.transaction) receipt.transaction = `${receipt.sender}-${receipt.amount_cents}-${receipt.sent_on || 'nodate'}`

  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  // Once per transaction
  const { data: seen } = await admin.from('zelle_receipts').select('id, status, order_id').eq('transaction', receipt.transaction).maybeSingle()
  if (seen) return json(200, { duplicate: true, status: seen.status, order_id: seen.order_id })

  // Orders waiting on Zelle or cash, delivering from a week ago onward, with what each should cost
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)
  const { data: waiting, error: waitError } = await admin.from('order_payments').select('order_id, email, status, method, delivery_override_cents').eq('status', 'unpaid').in('method', ['zelle', 'cash'])
  if (waitError) return json(500, { error: waitError.message })
  const candidates = []
  for (const w of waiting || []) {
    const { data: rows } = await admin.from('Orders').select('*').eq('order_id', w.order_id)
    const live = (rows || []).filter(r => r.status !== 'cancelled')
    if (!live.length || live[0].delivery_date < weekAgo) continue
    const { data: profile } = await admin.from('users').select('*').ilike('email', live[0].email).maybeSingle()
    const { data: discounts } = await admin.from('order_discounts').select('amount_cents').eq('order_id', w.order_id)
    const discount = (discounts || []).reduce((n, d) => n + Number(d.amount_cents || 0), 0) / 100
    const count = (type) => live.filter(r => r.item_type === type).reduce((n, r) => n + Number(r.quantity || 0), 0)
    const addOnsCost = live.filter(r => r.item_type === 'addon').reduce((n, r) => n + Number(r.total_order_price || 0) * Number(r.quantity || 0), 0)
    const { basePrice, complimentary } = pricingFor(profile)
    const price = priceOrder({ entreeCount: count('entree'), saladCount: count('salad'), addOnsCost, messengerFee: deliveryFeeFor(profile, w), discount, basePrice, complimentary, payBy: w.method, deliveryDate: live[0].delivery_date })
    const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || profile?.name || live[0].customer_name || ''
    candidates.push({ order_id: w.order_id, email: live[0].email, name, expected_cents: Math.round(price.total * 100), delivery_date: live[0].delivery_date, price })
  }

  let { match, reason, possible } = matchReceipt(receipt, candidates)

  // Nothing waiting fits: it may be money for an order already marked paid by hand. Tie them together
  // (no change to the order, no email) so the books show that payment as verified. Name AND amount only.
  if (!match) {
    const { data: handPaid } = await admin.from('order_payments').select('order_id, email, amount_cents, note').eq('status', 'paid').in('method', ['zelle', 'cash']).is('zelle_txn', null)
    const linkable = []
    for (const w of handPaid || []) {
      const { data: rows } = await admin.from('Orders').select('delivery_date, status').eq('order_id', w.order_id)
      const live = (rows || []).filter(r => r.status !== 'cancelled')
      if (!live.length || live[0].delivery_date < weekAgo) continue
      const { data: profile } = await admin.from('users').select('*').ilike('email', w.email).maybeSingle()
      linkable.push({ order_id: w.order_id, name: [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || profile?.name || '', expected_cents: w.amount_cents, note: w.note })
    }
    const linked = matchReceipt(receipt, linkable)
    if (linked.match && linked.reason !== 'amount alone') {
      const note = `${linked.match.note ? linked.match.note + ' · ' : ''}Zelle seen: ${receipt.sender}${receipt.memo ? ` · memo "${receipt.memo}"` : ''} · txn ${receipt.transaction}`
      await admin.from('order_payments').update({ zelle_txn: receipt.transaction, note, updated_at: new Date().toISOString() }).eq('order_id', linked.match.order_id)
      await admin.from('zelle_receipts').insert({ transaction: receipt.transaction, sender: receipt.sender, amount_cents: receipt.amount_cents, memo: receipt.memo || null, sent_on: receipt.sent_on || null, status: 'matched', order_id: linked.match.order_id, note: 'Linked to an order already marked paid' })
      return json(200, { matched: true, linked: true, order_id: linked.match.order_id, name: linked.match.name, reason: linked.reason })
    }
  }
  const base = { transaction: receipt.transaction, sender: receipt.sender, amount_cents: receipt.amount_cents, memo: receipt.memo || null, sent_on: receipt.sent_on || null }

  if (!match) {
    await admin.from('zelle_receipts').insert({ ...base, status: 'unmatched', note: reason, possible_order_ids: (possible || []).map(p => p.order_id) })
    return json(200, { matched: false, reason, possible: (possible || []).map(p => ({ order_id: p.order_id, name: p.name, expected: p.expected_cents / 100 })) })
  }

  // Mark the order paid (this is what confirms it) and send the confirmation once
  const { data: before } = await admin.from('order_payments').select('status').eq('order_id', match.order_id).maybeSingle()
  // Within the dollar allowance but not exact: the order's delivery fee is adjusted so its breakdown adds up to what arrived
  const fit = receipt.amount_cents !== match.expected_cents ? deliveryForReceived(match.price, receipt.amount_cents) : null
  const priced = fit ? { ...match.price, messengerFee: fit.delivery_cents / 100, tax: (fit.total_cents - Math.round((match.price.subtotal - match.price.discount) * 100) - fit.delivery_cents) / 100, total: fit.total_cents / 100 } : match.price
  const row = {
    order_id: match.order_id, email: match.email, status: 'paid', method: 'zelle', ...paymentSnapshot(priced), paid_via: 'auto', zelle_txn: receipt.transaction, amount_cents: receipt.amount_cents, ...(fit ? { delivery_override_cents: fit.delivery_cents } : {}),
    paid_at: new Date().toISOString(), note: `Zelle from ${receipt.sender}${receipt.memo ? ` · memo "${receipt.memo}"` : ''} · txn ${receipt.transaction}`, updated_at: new Date().toISOString()
  }
  const { error: payError } = await admin.from('order_payments').upsert(row, { onConflict: 'order_id' })
  if (payError) return json(500, { error: payError.message })
  await admin.from('zelle_receipts').insert({ ...base, status: 'matched', order_id: match.order_id, note: reason })

  let emailed = false
  if (before?.status !== 'paid' && process.env.RESEND_API_KEY) {
    try {
      const siteUrl = process.env.URL || new URL(req.url).origin
      await sendOrderEmails({ supabase: admin, resend: new Resend(process.env.RESEND_API_KEY), orderId: match.order_id, siteUrl, payment: { method: 'zelle', status: 'paid' } })
      emailed = true
    } catch (err) { console.error('Order emails failed:', err) }
  }
  const short = receipt.amount_cents !== match.expected_cents ? { expected: match.expected_cents / 100, received: receipt.amount_cents / 100 } : {}
  return json(200, { matched: true, order_id: match.order_id, name: match.name, reason, emailed, ...short })
}
