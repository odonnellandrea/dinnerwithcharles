import React, { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { summarizeWindows } from '../lib/deliveryWindows'
import { formatUsPhone } from '../lib/notificationConsent'
import { priceOrder, deliveryFeeFor, pricingFor } from '../lib/pricing'
import { askReceived } from '../lib/receivePayment'
import { awaySummary, isAwayOn } from '../lib/awayDates'
import { nextMonday } from '../lib/deliveryDate'
import DeliveryCharges, { smsLink } from './DeliveryCharges'
import { useFolds } from '../lib/useFolds'

const displayName = (p) => p.name || [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email
const niceDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

// Who has ordered for the week, who hasn't yet, and who's away: the question that gets asked
// every Thursday, answered on one screen.
export default function ThisWeek({ onOpenOrders }) {
  const [deliveryDate, setDeliveryDate] = useState('')
  const [live, setLive] = useState(null) // the delivery_settings row, if any
  const [ordered, setOrdered] = useState([])
  const [waiting, setWaiting] = useState([])
  const [away, setAway] = useState([])
  const [inactive, setInactive] = useState([])
  // Reminder text for the Text buttons, with {first}, {date} and {close} filled in per person. Remembered on this device.
  const DEFAULT_NUDGE = "Hi {first}, a gentle reminder that this week's menu closes {close}. We'd love to cook for you Monday {date} — order anytime at dinnerwithcharles.com."
  const [nudgeText, setNudgeText] = useState(() => { try { return localStorage.getItem('dwc-nudge-text') || DEFAULT_NUDGE } catch { return DEFAULT_NUDGE } })
  const [showNudge, setShowNudge] = useState(false)
  const saveNudge = (text) => { setNudgeText(text); try { localStorage.setItem('dwc-nudge-text', text) } catch {} }
  const personalNudge = (p) => {
    const first = String(displayName(p) || '').trim().split(/\s+/)[0] || 'there'
    const date = deliveryDate ? new Date(`${deliveryDate}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : 'Monday'
    const close = live?.order_close_datetime ? new Date(live.order_close_datetime).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : 'Thursday night'
    return nudgeText.replace(/\{first\}/g, first).replace(/\{date\}/g, date).replace(/\{close\}/g, close)
  }
  const nudgeLink = (p, phone) => `sms:${String(phone).replace(/[^\d+]/g, '')}&body=${encodeURIComponent(personalNudge(p))}`
  const [dishes, setDishes] = useState({ entree: [], salad: [], addon: [] }) // what's been ordered, per dish
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [fullNotes, setFullNotes] = useState(false)
  const [payments, setPayments] = useState({}) // order_id -> order_payments row
  const [receipts, setReceipts] = useState([]) // Zelle receipts the site couldn't match to an order
  const { closed, heading } = useFolds('dwc-thisweek-closed') // sections folded up, remembered in this browser
  const [collect, setCollect] = useState([]) // confirmed without payment and still unpaid, any week
  const [charges, setCharges] = useState({}) // order_id -> delivery/Uber charges for this delivery date
  const [receiptPick, setReceiptPick] = useState({}) // receipt id -> order_id chosen in the picker

  // The live delivery date if one is open, else the coming Monday
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('delivery_settings').select('*').eq('is_live', true).order('delivery_date', { ascending: false }).limit(1)
      setLive(data?.[0] || null)
      setDeliveryDate(data?.[0]?.delivery_date || nextMonday())
    })()
  }, [])

  useEffect(() => { if (deliveryDate) load() }, [deliveryDate])

  const load = async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true) // a quiet refresh keeps the page on screen while it re-reads
    setError('')
    const [ordersRes, peopleRes, awayRes, payRes, discountRes, receiptRes, chargeRes] = await Promise.all([
      supabase.from('Orders').select('*').eq('delivery_date', deliveryDate).neq('status', 'cancelled'),
      supabase.from('users').select('*').eq('approval_status', 'approved'),
      supabase.from('away_dates').select('*').lte('starts_on', deliveryDate).gte('ends_on', deliveryDate),
      supabase.from('order_payments').select('*'),
      supabase.from('order_discounts').select('order_id, amount_cents'),
      supabase.from('zelle_receipts').select('*').eq('status', 'unmatched').order('created_at', { ascending: false }),
      supabase.from('order_charges').select('*').eq('delivery_date', deliveryDate).order('created_at')
    ])
    setCharges((chargeRes.error ? [] : chargeRes.data || []).reduce((acc, c) => { (acc[c.order_id] ||= []).push(c); return acc }, {}))
    setReceipts(receiptRes.error ? [] : (receiptRes.data || []))
    if (ordersRes.error || peopleRes.error) { setError((ordersRes.error || peopleRes.error).message); setLoading(false); return }
    const people = peopleRes.data || []
    const byEmail = Object.fromEntries(people.map(p => [String(p.email).toLowerCase(), p]))
    const awayRows = awayRes.data || []
    const awayByUser = awayRows.reduce((acc, r) => { (acc[r.user_id] ||= []).push(r); return acc }, {})
    const payments = Object.fromEntries((payRes.data || []).map(p => [p.order_id, p]))
    setPayments(payments)
    const discounts = (discountRes.data || []).reduce((acc, d) => { acc[d.order_id] = (acc[d.order_id] || 0) + d.amount_cents / 100; return acc }, {})

    // One card per order
    const orders = Object.values((ordersRes.data || []).reduce((acc, row) => {
      const key = row.order_id
      acc[key] ||= { order_id: key, email: String(row.email).toLowerCase(), name: row.customer_name, delivery_time_slot: row.delivery_time_slot, special_notes: row.special_notes, delivery_notes: row.delivery_notes, status: row.status, rows: [] }
      acc[key].rows.push(row)
      return acc
    }, {})).map(o => {
      const profile = byEmail[o.email]
      const count = (type) => o.rows.filter(r => r.item_type === type).reduce((n, r) => n + Number(r.quantity || 0), 0)
      const addOnsCost = o.rows.filter(r => r.item_type === 'addon').reduce((n, r) => n + Number(r.total_order_price || 0) * Number(r.quantity || 0), 0)
      const { basePrice, complimentary } = pricingFor(profile)
      // The price depends on how it's paid (card costs more), so keep a way to price it for the method actually used
      const priceFor = (payBy) => priceOrder({ entreeCount: count('entree'), saladCount: count('salad'), addOnsCost, messengerFee: deliveryFeeFor(profile, payments[o.order_id]), discount: discounts[o.order_id] || 0, basePrice, complimentary, payBy, deliveryDate: o.rows[0]?.delivery_date })
      const price = priceFor(payments[o.order_id]?.method || null)
      const pay = complimentary ? 'free' : 'unpaid' // default; the saved row wins at render time
      // Nothing is confirmed until it's paid. Orders placed before payments were recorded (no row) count as before.
      const awaiting = payments[o.order_id]?.status === 'unpaid' && !complimentary && !payments[o.order_id]?.confirmed_without_payment_at
      // Confirmed by hand before payment: counts for the kitchen, payment still due
      const confirmedDue = payments[o.order_id]?.status === 'unpaid' && !complimentary && !!payments[o.order_id]?.confirmed_without_payment_at
      return { ...o, name: profile ? displayName(profile) : (o.name && !o.name.includes('@') ? o.name : o.email), entrees: count('entree'), sides: count('salad'), addons: count('addon'), total: price.total, tax: price.tax, price, priceFor, food: price.complimentary ? 0 : price.total - price.messengerFee, complimentary, pay, household: profile?.household === true, awaiting, confirmedDue, phone: profile?.phone_number || profile?.delivery_phone || '',
        allergies: (profile?.allergies || '').trim(), health: (profile?.health_restrictions || '').trim(), preferences: (profile?.preference_restrictions || '').trim() }
    }).sort((a, b) => a.name.localeCompare(b.name))

    const orderedEmails = new Set(orders.map(o => o.email))
    // Household (Mom, parents) are never "expected" to order, so they don't count as waiting either
    const everyoneNotOrdered = people.filter(p => !orderedEmails.has(String(p.email).toLowerCase()) && p.household !== true)
    // Inactive customers (set on the Approvals tab) aren't expected to order, so they don't count as waiting
    const inactivePeople = everyoneNotOrdered.filter(p => p.inactive === true)
    const notOrdered = everyoneNotOrdered.filter(p => p.inactive !== true)
    const awayPeople = notOrdered.filter(p => isAwayOn(awayByUser[p.id], deliveryDate)).map(p => ({ ...p, awayText: awaySummary(awayByUser[p.id]) }))
    const stillWaiting = notOrdered.filter(p => !isAwayOn(awayByUser[p.id], deliveryDate))
    // Dish tallies: how many of each, and who, for the bars
    const tally = { entree: {}, salad: {}, addon: {} }
    // Unfinished card payments aren't confirmed, so the kitchen doesn't count them yet
    orders.filter(o => !o.awaiting).forEach(o => o.rows.forEach(r => {
      const bucket = tally[r.item_type]; if (!bucket) return
      const entry = bucket[r.item_name] ||= { name: r.item_name, count: 0, who: [] }
      entry.count += Number(r.quantity || 0)
      entry.who.push(o.name + (Number(r.quantity) > 1 ? ` ×${r.quantity}` : ''))
    }))
    setDishes(Object.fromEntries(Object.entries(tally).map(([type, byName]) => [type, Object.values(byName).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))])))
    setOrdered(orders)
    // Orders confirmed without payment that are still unpaid, from any week, for the Collect payment list
    const dueIds = Object.values(payments).filter(p => p.status === 'unpaid' && p.confirmed_without_payment_at).map(p => p.order_id)
    if (dueIds.length) {
      const { data: dueRows } = await supabase.from('Orders').select('order_id, email, customer_name, delivery_date, status').in('order_id', dueIds)
      const byOrder = (dueRows || []).reduce((acc, r) => { (acc[r.order_id] ||= []).push(r); return acc }, {})
      setCollect(dueIds.map(id => {
        const rows = (byOrder[id] || []).filter(r => r.status !== 'cancelled')
        if (!rows.length) return null
        const person = byEmail[String(rows[0].email).toLowerCase()]
        const pay = payments[id]
        return { order_id: id, email: String(rows[0].email).toLowerCase(), name: person ? displayName(person) : (rows[0].customer_name && !rows[0].customer_name.includes('@') ? rows[0].customer_name : rows[0].email), delivery_date: rows[0].delivery_date, delivered: rows.every(r => r.status === 'delivered'), total: (pay.amount_cents || 0) / 100, tax: (pay.tax_cents || 0) / 100, phone: person?.phone_number || person?.delivery_phone || '' }
      }).filter(Boolean).sort((a, b) => String(a.delivery_date).localeCompare(String(b.delivery_date))))
    } else setCollect([])
    setWaiting(stillWaiting.sort((a, b) => displayName(a).localeCompare(displayName(b))))
    setAway(awayPeople.sort((a, b) => displayName(a).localeCompare(displayName(b))))
    setInactive(inactivePeople.sort((a, b) => displayName(a).localeCompare(displayName(b))))
    setLoading(false)
  }

  const card = { background: 'var(--a-surface)', padding: '20px', marginBottom: '20px', border: '1px solid var(--a-border)' }
  const chip = (label, value, strong) => (
    <div style={{ flex: '1 1 110px', padding: '14px 16px', background: strong ? 'var(--a-green)' : 'var(--a-cream)', border: '1px solid var(--a-border)' }}>
      <p style={{ margin: 0, fontSize: '28px', fontWeight: '700', color: strong ? 'var(--a-cream)' : 'var(--a-green)', lineHeight: 1 }}>{value}</p>
      <p style={{ margin: '6px 0 0 0', fontSize: '12px', letterSpacing: '0.08em', textTransform: 'uppercase', color: strong ? 'var(--a-gold)' : 'var(--a-muted)' }}>{label}</p>
    </div>
  )
  // Paid / unpaid / free: the saved row, else free for a complimentary customer, else unpaid
  const payOf = (o) => payments[o.order_id]?.status || o.pay
  const methodOf = (o) => ({ card: 'card', bank: 'bank', zelle: 'Zelle', cash: 'cash' }[payments[o.order_id]?.method] || '')
  const paidOn = (o) => payments[o.order_id]?.paid_at
  // For Zelle and cash: was the money actually seen (a Chase transaction tied to it), or did you mark it by hand?
  const verifiedTag = (o) => { const p = payments[o.order_id]; if (!p || !['zelle', 'cash'].includes(p.method) || p.status !== 'paid') return ''; return p.zelle_txn ? ' ✓ Zelle seen' : p.paid_via === 'stripe' ? '' : ' · by hand' }
  // A Zelle the site couldn't place: the admin picks the order it paid for (which marks it paid and
  // sends the confirmation), or sets it aside
  const applyReceipt = async (r) => {
    const chosen = receiptPick[r.id] || r.possible_order_ids?.[0] || ''
    const o = ordered.find(x => x.order_id === chosen)
    if (!o) { alert('Choose the order this payment is for.'); return }
    const wasPaid = payOf(o) === 'paid'
    const done = await setPayment(o, 'paid', 'zelle', { defaultCents: r.amount_cents, via: 'receipt' })
    if (!done) return
    await supabase.from('zelle_receipts').update({ status: 'matched', order_id: o.order_id, note: wasPaid ? 'Linked to an order already marked paid' : 'Matched by hand' }).eq('id', r.id)
    await supabase.from('order_payments').update({ paid_via: 'receipt', zelle_txn: r.transaction || null, note: `Zelle from ${r.sender}${r.memo ? ` · memo "${r.memo}"` : ''} · txn ${r.transaction}` }).eq('order_id', o.order_id)
    setReceipts(prev => prev.filter(x => x.id !== r.id))
  }
  const dismissReceipt = async (r) => {
    if (!window.confirm(`Set aside the $${(r.amount_cents / 100).toFixed(2)} from ${r.sender}? It won't be matched to an order.`)) return
    await supabase.from('zelle_receipts').update({ status: 'dismissed' }).eq('id', r.id)
    setReceipts(prev => prev.filter(x => x.id !== r.id))
  }

  const setPayment = async (o, status, method, opts = {}) => {
    // Marking paid asks how much arrived; a different amount adjusts this order's delivery fee (and
    // tax and total) so the breakdown matches what was received. Cancel leaves the order as it was.
    let received = null
    const existing0 = payments[o.order_id]
    if (status === 'paid' && o.price) {
      // Zelle or cash is the base price: if the order was priced as a card order (the customer's usual way
      // to pay), price it for the method actually used so the amount due is right
      const payBy = method || existing0?.method || null
      const price = o.priceFor && payBy && payBy !== o.price.payBy ? o.priceFor(payBy) : o.price
      received = askReceived({ price, name: o.name, defaultCents: opts.defaultCents })
      if (!received) return false
    }
    const existing = payments[o.order_id]
    const row = { order_id: o.order_id, email: o.email, status, method: method || existing?.method || null, amount_cents: null, pretax_cents: null, tax_cents: null, paid_at: status === 'paid' ? (existing?.status === 'paid' && existing.paid_at ? existing.paid_at : new Date().toISOString()) : null, paid_via: status === 'paid' ? (opts.via || 'manual') : null, updated_at: new Date().toISOString() }
    if (status !== 'paid') row.zelle_txn = null
    if (received) {
      Object.assign(row, received.snapshot)
      if (received.deliveryOverrideCents != null) row.delivery_override_cents = received.deliveryOverrideCents
    } else if (status !== 'paid') {
      // Back to unpaid (or free): forget the snapshot and any delivery adjustment made when it was paid
      Object.assign(row, { food_cents: null, delivery_cents: null, discount_cents: null, due_cents: null, delivery_override_cents: null })
    } else {
      Object.assign(row, { amount_cents: Math.round(o.total * 100), pretax_cents: Math.round((o.total - (o.tax || 0)) * 100), tax_cents: Math.round((o.tax || 0) * 100) })
    }
    const wasUnpaid = (payments[o.order_id]?.status || 'unpaid') !== 'paid'
    const { error: saveError } = await supabase.from('order_payments').upsert(row, { onConflict: 'order_id' })
    if (saveError) { alert('Could not save the payment: ' + saveError.message); return false }
    setPayments(prev => ({ ...prev, [o.order_id]: { ...prev[o.order_id], ...row } }))
    // Paying is what confirms an order, so the confirmation email goes out now (once)
    if (status === 'paid' && wasUnpaid && (o.awaiting || o.confirmedDue)) sendOrderConfirmation(o.order_id) // an order confirmed earlier gets the paid receipt
    // Re-read the week so the order moves out of Awaiting payment, and the dish totals and counts include it
    load({ quiet: true })
    return true
  }
  const sendOrderConfirmation = async (orderId) => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/.netlify/functions/send-email', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify({ type: 'order_confirmation', order_id: orderId }) })
      if (!res.ok) { const { error } = await res.json().catch(() => ({})); alert('Marked paid, but the confirmation email failed: ' + (error || res.status)) }
    } catch (err) { alert('Marked paid, but the confirmation email failed: ' + err.message) }
  }
  // Confirm an unpaid order by hand (a regular customer): it counts for the kitchen, the customer gets the
  // confirmation email saying payment is due, and the reminders and the Collect payment list take it from there.
  const confirmWithoutPayment = async (o) => {
    const first = String(o.name || '').split(' ')[0]
    if (!window.confirm(`Confirm ${o.name}'s order without payment?\n\nIt counts for the kitchen, and ${first} gets a confirmation email saying $${o.total.toFixed(2)} is due. They're reminded automatically (the day after, and on delivery morning), and you can text them the pay link from "Collect payment".`)) return
    const now = new Date().toISOString()
    const existing = payments[o.order_id]
    const { error: confirmError } = await supabase.from('order_payments').upsert({ order_id: o.order_id, email: o.email, status: 'unpaid', method: existing?.method || 'zelle', amount_cents: existing?.amount_cents ?? Math.round(o.total * 100), confirmed_without_payment_at: now, updated_at: now }, { onConflict: 'order_id' })
    if (confirmError) { alert('Could not confirm the order: ' + confirmError.message); return }
    setPayments(prev => ({ ...prev, [o.order_id]: { ...prev[o.order_id], status: 'unpaid', confirmed_without_payment_at: now } }))
    sendOrderConfirmation(o.order_id)
    load({ quiet: true })
  }
  const payLinkText = (c) => `Hi ${String(c.name).split(' ')[0]}, a reminder that payment of $${c.total.toFixed(2)} is due for your Dinner with Charles order${c.delivery_date ? ` on ${new Date(`${c.delivery_date}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}` : ''}. You can pay by Zelle or cash, or by card here: ${window.location.origin}/?pay=${encodeURIComponent(c.order_id)} Thank you!`
  const markCollectPaid = async (c) => {
    if (!window.confirm(`Mark ${c.name}'s $${c.total.toFixed(2)} as paid?`)) return
    await setPayment({ order_id: c.order_id, email: c.email, name: c.name, total: c.total, tax: c.tax, confirmedDue: true, awaiting: false }, 'paid')
  }
  const cancelOrder = async (o) => {
    if (!window.confirm(`Cancel ${o.name}'s order? They'll be able to place a new one for this delivery date.`)) return
    const { error } = await supabase.from('Orders').update({ status: 'cancelled' }).eq('order_id', o.order_id)
    if (error) { alert('Could not cancel: ' + error.message); return }
    load()
  }
  const quietLink = { background: 'none', border: 'none', padding: 0, color: 'var(--a-quiet)', textDecoration: 'underline', cursor: 'pointer', fontSize: '12px', fontFamily: 'inherit' }
  // Same as the Orders tab: mark delivered. The reheat guide is sent at noon by the reheat-guides function.
  const markDelivered = async (o, delivered) => {
    const { error: updateError } = await supabase.from('Orders').update({ status: delivered ? 'delivered' : 'pending' }).eq('order_id', o.order_id)
    if (updateError) { alert('Could not update the order: ' + updateError.message); return }
    setOrdered(prev => prev.map(x => x.order_id === o.order_id ? { ...x, status: delivered ? 'delivered' : 'pending' } : x))
    // The reheat guide goes out to everyone at noon on delivery day (reheat-guides function), not here
  }
  // Customers only: household orders (Mom, parents) are listed below but not counted
  const confirmedOrders = ordered.filter(o => !o.awaiting)
  const customerOrders = ordered.filter(o => !o.household && !o.awaiting)
  const awaitingOrders = ordered.filter(o => o.awaiting)
  const unpaid = customerOrders.filter(o => payOf(o) === 'unpaid').length
  // Food only: the courier fee is passed through at cost, so it isn't income
  const expected = customerOrders.reduce((n, o) => n + o.food, 0)
  const maxCount = Math.max(1, ...Object.values(dishes).flat().map(d => d.count))

  // One thin bar per dish, all on the same scale, the count at the end, names on hover
  const barList = (title, items) => items.length > 0 && (
    <div style={{ marginBottom: '18px' }}>
      <p style={{ margin: '0 0 8px 0', fontSize: '11px', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--a-gold)', fontWeight: '600' }}>{title}</p>
      {items.map(d => (
        <div key={d.name} title={d.who.join(', ')} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 46%) 1fr', gap: '10px', alignItems: 'center', padding: '5px 0' }}>
          <span style={{ fontSize: '13px', color: 'var(--a-ink)', lineHeight: 1.3 }}>{d.name}</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span role="img" aria-label={`${d.count} order${d.count === 1 ? '' : 's'}`} style={{ display: 'block', height: '10px', width: `${(d.count / maxCount) * 100}%`, minWidth: '4px', background: 'var(--a-green)' }} />
            <span style={{ fontSize: '12px', color: 'var(--a-muted)', fontVariantNumeric: 'tabular-nums' }}>{d.count}</span>
          </span>
        </div>
      ))}
    </div>
  )

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
        <div>
          <h2 style={{ color: 'var(--a-green)', margin: '0 0 4px 0' }}>This Week</h2>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--a-muted)' }}>
            Delivery {deliveryDate ? niceDate(deliveryDate) : '…'}{live ? (live.is_live ? ' · ordering is open' : '') : ' · no menu is live yet'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <label htmlFor="weekDate" style={{ fontSize: '12px', color: 'var(--a-muted)' }}>Other week</label>
          <input id="weekDate" type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} style={{ padding: '6px 10px', border: '1px solid var(--a-border)', fontFamily: 'inherit' }} />
          <button onClick={load} style={{ padding: '6px 12px', background: 'var(--a-surface)', color: 'var(--a-green)', border: '1px solid var(--a-green)', cursor: 'pointer', fontSize: '12px', fontFamily: 'inherit' }}>Refresh</button>
        </div>
      </div>

      {error && <p style={{ color: 'var(--a-bad-ink)', background: 'var(--a-bad-bg)', border: '1px solid var(--a-bad-border)', padding: '12px 16px', fontSize: '13px' }}>Couldn't load this week: {error}</p>}
      {loading ? <p>Loading...</p> : (
        <>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '20px' }}>
            {chip('Ordered', customerOrders.length, true)}
            {chip('Not yet', waiting.length)}
            {chip('Away', away.length)}
            {chip('Unpaid', unpaid)}
            {chip('Expected', `$${Math.round(expected)}`)}
          </div>

          {awaitingOrders.length > 0 && (
            <div style={{ ...card, background: 'var(--a-warn-bg)', border: '1px solid var(--a-warn-border)' }}>
              {heading('awaiting', `Awaiting payment (${awaitingOrders.length})`, { color: 'var(--a-warn-ink)', margin: '0 0 4px 0' })}
              {!closed.awaiting && (<>
              <p style={{ margin: '0 0 10px 0', fontSize: '12px', color: 'var(--a-warn-ink)' }}>Saved but not paid. Not confirmed, and not counted for the kitchen, until the payment is in. Mark paid confirms the order and sends the confirmation email.</p>
              {awaitingOrders.map(o => (
                <div key={o.order_id} style={{ padding: '8px 0', borderTop: '1px solid var(--a-warn-border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                    <span style={{ fontSize: '14px', fontWeight: '600', color: 'var(--a-ink)' }}>{o.name} <span style={{ fontWeight: '500', fontSize: '12px', color: 'var(--a-warn-ink)' }}>· {methodOf(o) === 'card' ? 'card checkout not finished' : `waiting on ${methodOf(o) || 'payment'}`}</span></span>
                    <span style={{ fontSize: '13px', fontWeight: '600', color: 'var(--a-ink)' }}>${o.total.toFixed(2)}</span>
                  </div>
                  <p style={{ margin: '2px 0 6px 0', fontSize: '12px', color: 'var(--a-muted)' }}>{o.entrees} entrée{o.entrees === 1 ? '' : 's'} · {o.sides} side{o.sides === 1 ? '' : 's'}{o.addons ? ` · ${o.addons} add-on${o.addons === 1 ? '' : 's'}` : ''}</p>
                  <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {o.phone && <a href={`sms:${String(o.phone).replace(/[^\d+]/g, '')}&body=${encodeURIComponent(methodOf(o) === 'card' ? `Hi ${o.name.split(' ')[0]}, your Dinner with Charles order for Monday is saved but the card payment didn’t go through, so it isn’t confirmed yet. You can finish it under Order History at dinnerwithcharles.com, or let us know if you’d rather pay by Zelle or cash.` : `Hi ${o.name.split(' ')[0]}, your Dinner with Charles order for Monday is saved and waiting on your $${o.total.toFixed(0)} payment. Once it lands we’ll confirm it. Thank you!`)}`} style={{ padding: '5px 12px', background: 'var(--a-green)', color: 'var(--a-cream)', fontSize: '12px', fontWeight: '600', textDecoration: 'none' }}>Text</a>}
                    <button onClick={() => setPayment(o, 'paid')} style={{ padding: '5px 12px', background: 'var(--a-surface)', color: 'var(--a-green)', border: '1px solid var(--a-green)', fontSize: '12px', fontWeight: '600', cursor: 'pointer', fontFamily: 'inherit' }}>Mark paid · confirms</button>
                    <button onClick={() => confirmWithoutPayment(o)} style={{ padding: '5px 12px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', fontSize: '12px', fontWeight: '600', cursor: 'pointer', fontFamily: 'inherit' }}>Confirm without payment</button>
                    <button onClick={() => cancelOrder(o)} style={{ ...quietLink, color: 'var(--a-bad-ink)' }}>Cancel order</button>
                  </div>
                </div>
              ))}
              </>)}
            </div>
          )}

          {collect.length > 0 && (() => {
            const t = new Date(); const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
            const shortDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
            return (
              <div style={{ ...card, border: '1px solid var(--a-warn-border)' }}>
                {heading('collect', `Collect payment (${collect.length})`, { color: 'var(--a-warn-ink)', margin: '0 0 4px 0' })}
                <div hidden={!!closed.collect}>
                  <p style={{ margin: '0 0 10px 0', fontSize: '12px', color: 'var(--a-muted)' }}>Confirmed without payment and still unpaid. Reminder emails go out on their own before delivery; once an order is delivered, text the pay link from here.</p>
                  {collect.map(c => {
                    const overdue = c.delivery_date < today || c.delivered
                    return (
                      <div key={c.order_id} style={{ padding: '8px 0', borderTop: '1px solid var(--a-hair)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '14px', fontWeight: '600', color: 'var(--a-ink)' }}>{c.name} <span style={{ fontWeight: '500', fontSize: '12px', color: overdue ? 'var(--a-bad-ink)' : 'var(--a-muted)' }}>· {overdue ? `delivered ${shortDate(c.delivery_date)}, unpaid` : `delivers ${shortDate(c.delivery_date)}`}</span></span>
                          <span style={{ fontSize: '13px', fontWeight: '600', color: 'var(--a-ink)' }}>${c.total.toFixed(2)}</span>
                        </div>
                        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginTop: '6px' }}>
                          {c.phone ? <a href={smsLink(c.phone, payLinkText(c))} style={{ padding: '5px 12px', background: 'var(--a-green)', color: 'var(--a-cream)', fontSize: '12px', fontWeight: '600', textDecoration: 'none' }}>Text pay link</a> : <span style={{ fontSize: '12px', color: 'var(--a-muted)' }}>No phone number on file</span>}
                          <button onClick={() => navigator.clipboard?.writeText(payLinkText(c))} style={quietLink}>Copy message</button>
                          <button onClick={() => markCollectPaid(c)} style={quietLink}>Mark paid</button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })()}

          {ordered.length > 0 && (
            <div style={card}>
              {heading('dishes', "What's been ordered", { margin: '0 0 4px 0' })}
              {!closed.dishes && (<>
              <p style={{ margin: '0 0 14px 0', fontSize: '12px', color: 'var(--a-faint)' }}>Orders per dish. Hover or hold a bar to see who.</p>
              {barList('Entrées', dishes.entree)}
              {barList('Sides', dishes.salad)}
              {barList('Add-ons', dishes.addon)}
              </>)}
            </div>
          )}

          {ordered.some(o => !o.awaiting && (o.special_notes || o.allergies || o.health || o.preferences)) && (() => {
            const flagged = ordered.filter(o => !o.awaiting && (o.special_notes || o.allergies || o.health || o.preferences))
            const clip = (text, n = 48) => text.length > n ? text.slice(0, n - 1).trimEnd() + '…' : text
            return (
              <div style={{ ...card, borderLeft: '4px solid var(--a-gold)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '12px' }}>
                  {heading('notes', `Notes for the kitchen (${flagged.length})`, { margin: '0 0 10px 0' })}
                  {!closed.notes && <button onClick={() => setFullNotes(v => !v)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--a-green)', textDecoration: 'underline', cursor: 'pointer', fontSize: '12px', fontFamily: 'inherit' }}>{fullNotes ? 'Short version' : 'Full notes'}</button>}
                </div>
                {!closed.notes && flagged.map(o => fullNotes ? (
                  <div key={o.order_id} style={{ padding: '10px 0', borderTop: '1px solid var(--a-hair)' }}>
                    <p style={{ margin: '0 0 4px 0', fontSize: '14px', fontWeight: '600', color: 'var(--a-ink)' }}>{o.name}</p>
                    {o.allergies && <p style={{ margin: '2px 0', fontSize: '13px', color: 'var(--a-bad-ink)' }}><strong>Allergies:</strong> {o.allergies}</p>}
                    {o.health && <p style={{ margin: '2px 0', fontSize: '13px', color: 'var(--a-ink)' }}><strong>Health:</strong> {o.health}</p>}
                    {o.preferences && <p style={{ margin: '2px 0', fontSize: '13px', color: 'var(--a-ink)' }}><strong>Preferences:</strong> {o.preferences}</p>}
                    {o.special_notes && <p style={{ margin: '2px 0', fontSize: '13px', color: 'var(--a-gold-ink)' }}><strong>This order:</strong> {o.special_notes}</p>}
                  </div>
                ) : (
                  <p key={o.order_id} style={{ margin: 0, padding: '5px 0', borderTop: '1px solid var(--a-hair)', fontSize: '13px', color: 'var(--a-ink)', lineHeight: 1.5 }}>
                    <strong>{o.name.split(' ')[0]}:</strong>{' '}
                    {o.allergies && <span style={{ color: 'var(--a-bad-ink)' }}>{clip(o.allergies)}</span>}
                    {o.allergies && (o.health || o.preferences || o.special_notes) ? ' · ' : ''}
                    {[o.health, o.preferences].filter(Boolean).map(t => clip(t)).join(' · ')}
                    {(o.health || o.preferences) && o.special_notes ? ' · ' : ''}
                    {o.special_notes && <span style={{ color: 'var(--a-gold-ink)' }}>{clip(o.special_notes)}</span>}
                  </p>
                ))}
              </div>
            )
          })()}

          <div style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '12px', marginBottom: closed.waiting ? 0 : '12px' }}>
              {heading('waiting', `Not yet ordered (${waiting.length})`, { margin: 0 })}
              {!closed.waiting && waiting.length > 0 && (
                <button onClick={() => setShowNudge(v => !v)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--a-green)', textDecoration: 'underline', cursor: 'pointer', fontSize: '12px', fontFamily: 'inherit' }}>
                  {showNudge ? 'Hide the text' : 'Edit the text'}
                </button>
              )}
            </div>
            {!closed.waiting && (<>
            {showNudge && (
              <div style={{ marginBottom: '12px' }}>
                <textarea value={nudgeText} onChange={(e) => saveNudge(e.target.value)} rows={4}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--a-border)', fontFamily: 'inherit', fontSize: '14px', lineHeight: 1.5, resize: 'vertical' }} />
                <p style={{ margin: '6px 0 0 0', fontSize: '12px', color: 'var(--a-faint)' }}>
                  {'{first}'}, {'{date}'} and {'{close}'} fill in per person. The Text buttons open Messages with this ready to send.
                  {' '}<button onClick={() => saveNudge(DEFAULT_NUDGE)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--a-green)', textDecoration: 'underline', cursor: 'pointer', fontSize: '12px', fontFamily: 'inherit' }}>Reset</button>
                </p>
                {waiting[0] && <p style={{ margin: '8px 0 0 0', fontSize: '12px', color: 'var(--a-muted)', fontStyle: 'italic' }}>For {displayName(waiting[0])}: “{personalNudge(waiting[0])}”</p>}
              </div>
            )}
            {waiting.length === 0 && <p style={{ margin: 0, fontSize: '14px', color: 'var(--a-muted)' }}>Everyone who's home has ordered.</p>}
            {waiting.map(p => {
              const phone = p.phone_number || p.delivery_phone
              return (
                <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '8px 0', borderTop: '1px solid var(--a-hair)' }}>
                  <span style={{ fontSize: '14px', color: 'var(--a-ink)' }}>{displayName(p)}<span style={{ color: 'var(--a-faint)', fontSize: '12px' }}> · {p.email}</span></span>
                  <span style={{ display: 'flex', gap: '8px', fontSize: '12px' }}>
                    {p.sms_opt_in === true && phone && <a href={nudgeLink(p, phone)} style={{ color: 'var(--a-green)', fontWeight: '600', textDecoration: 'none', border: '1px solid var(--a-green)', padding: '3px 10px' }}>Text</a>}
                    <a href={`mailto:${p.email}`} style={{ color: 'var(--a-green)', fontWeight: '600', textDecoration: 'none', border: '1px solid var(--a-border)', padding: '3px 10px' }}>Email</a>
                  </span>
                </div>
              )
            })}
            {inactive.length > 0 && (
              <p style={{ margin: '12px 0 0 0', fontSize: '12px', color: 'var(--a-faint)' }} title={inactive.map(p => displayName(p)).join(', ')}>
                Not counted: {inactive.length} inactive customer{inactive.length === 1 ? '' : 's'} ({inactive.map(p => displayName(p)).join(', ')}).
              </p>
            )}
            </>)}
          </div>

          {receipts.length > 0 && (
            <div style={{ ...card, border: '1px solid var(--a-green)' }}>
              {heading('zelle', `Zelle received, not yet matched (${receipts.length})`, { margin: '0 0 4px 0' })}
              {!closed.zelle && (<>
              <p style={{ margin: '0 0 10px 0', fontSize: '12px', color: 'var(--a-muted)' }}>Money that arrived but didn’t line up with one order on its own. Pick the order it pays for. An unpaid order is marked paid and confirmed; one you already marked paid is just tied to this payment, so it shows as verified.</p>
              {receipts.map(r => (
                <div key={r.id} style={{ padding: '10px 0', borderTop: '1px solid var(--a-hair)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '14px', fontWeight: '600', color: 'var(--a-ink)' }}>${(r.amount_cents / 100).toFixed(2)} from {r.sender}{r.memo ? <span style={{ fontWeight: '400', color: 'var(--a-muted)' }}> · memo “{r.memo}”</span> : ''}</span>
                    <span style={{ fontSize: '12px', color: 'var(--a-muted)' }}>{r.sent_on || ''}{r.note ? ` · ${r.note}` : ''}</span>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginTop: '8px' }}>
                    <select value={receiptPick[r.id] || (r.possible_order_ids?.[0] || '')} onChange={e => setReceiptPick(p => ({ ...p, [r.id]: e.target.value }))} style={{ flex: 1, minWidth: '200px', padding: '7px 10px', border: '1px solid var(--a-border)', background: 'var(--a-surface)', color: 'var(--a-ink)', fontSize: '13px', fontFamily: 'inherit' }}>
                      <option value="">Which order is this for?</option>
                      {ordered.filter(o => payOf(o) !== 'free').map(o => <option key={o.order_id} value={o.order_id}>{o.name} · ${o.total.toFixed(2)}{o.awaiting ? ' · awaiting' : payOf(o) === 'paid' ? ' · already marked paid' : ''}</option>)}
                    </select>
                    <button onClick={() => applyReceipt(r)} style={{ padding: '7px 14px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', cursor: 'pointer', fontSize: '13px', fontWeight: '600', fontFamily: 'inherit' }}>Match to that order</button>
                    <button onClick={() => dismissReceipt(r)} style={quietLink}>Set aside</button>
                  </div>
                </div>
              ))}
              </>)}
            </div>
          )}

          <div style={card}>
            {heading('ordered', `Ordered (${customerOrders.length}${confirmedOrders.length > customerOrders.length ? ` + ${confirmedOrders.length - customerOrders.length} household` : ''})`)}
            {!closed.ordered && (<>
            {confirmedOrders.length === 0 && <p style={{ margin: 0, fontSize: '14px', color: 'var(--a-muted)' }}>No orders yet for this date.</p>}
            {confirmedOrders.map(o => {
              const pay = payOf(o)
              const delivered = o.status === 'delivered'
              const done = delivered && pay !== 'unpaid'
              const pill = (text, tone) => (
                <span style={{ padding: '2px 8px', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap',
                  background: tone === 'done' ? 'var(--a-good-bg)' : tone === 'warn' ? 'var(--a-bad-bg)' : 'var(--a-warn-bg)',
                  color: tone === 'done' ? 'var(--a-green)' : tone === 'warn' ? 'var(--a-bad-ink)' : 'var(--a-warn-ink)' }}>{text}</span>
              )
              const quiet = { background: 'none', border: 'none', padding: 0, color: 'var(--a-quiet)', textDecoration: 'underline', cursor: 'pointer', fontSize: '12px', fontFamily: 'inherit' }
              const primary = { padding: '5px 12px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', cursor: 'pointer', fontSize: '12px', fontWeight: '600', fontFamily: 'inherit' }
              return (
                <div key={o.order_id} style={{ padding: '10px 0', borderTop: '1px solid var(--a-hair)', opacity: done ? 0.62 : 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'baseline' }}>
                    <span style={{ fontSize: '14px', color: 'var(--a-ink)', fontWeight: '600' }}>{done ? '✓ ' : ''}{o.name}{o.household && <span style={{ marginLeft: '8px', padding: '1px 7px', fontSize: '10px', fontWeight: '600', background: 'var(--a-hair)', color: 'var(--a-muted)', verticalAlign: 'middle' }}>Household</span>}</span>
                    <span style={{ fontSize: '13px', color: 'var(--a-green)', fontWeight: '600' }}>{o.complimentary ? 'Complimentary' : `$${o.total.toFixed(2)}`}</span>
                  </div>
                  <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: 'var(--a-muted)' }}>
                    {o.entrees} entrée{o.entrees === 1 ? '' : 's'} · {o.sides} side{o.sides === 1 ? '' : 's'}{o.addons ? ` · ${o.addons} add-on${o.addons === 1 ? '' : 's'}` : ''}
                  </p>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '7px', alignItems: 'center' }}>
                    {delivered ? pill('Delivered', 'done') : pill('Not delivered', 'soft')}
                    {pay === 'paid' ? pill(`Paid${methodOf(o) ? ' · ' + methodOf(o) : ''}${verifiedTag(o)}`, 'done')
                      : pay === 'processing' ? pill('Bank transfer on its way', 'soft')
                      : pay === 'free' ? pill('Free', 'done')
                      : o.confirmedDue ? pill(`Confirmed · payment due${methodOf(o) ? ' · ' + methodOf(o) : ''}`, 'warn')
                      : pill(methodOf(o) ? `Awaiting payment · ${methodOf(o)}` : 'Unpaid', 'warn')}
                  </div>
                  {/* Solid buttons only for what is still to do; everything else is a quiet link */}
                  <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '7px', alignItems: 'center' }}>
                    {!delivered && <button onClick={() => markDelivered(o, true)} style={primary}>Mark delivered</button>}
                    {(pay === 'unpaid' || pay === 'processing') && <button onClick={() => setPayment(o, 'paid')} style={primary}>Mark paid</button>}
                    {delivered && <button onClick={() => markDelivered(o, false)} style={quiet}>Mark undelivered</button>}
                    {pay !== 'unpaid' && <button onClick={() => setPayment(o, 'unpaid')} style={quiet}>Mark unpaid</button>}
                    {pay === 'free' && <button onClick={() => setPayment(o, 'paid')} style={quiet}>Mark paid</button>}
                    {pay !== 'free' && <button onClick={() => setPayment(o, 'free')} style={quiet}>Mark free</button>}
                  </div>
                  {!o.complimentary && (
                    <DeliveryCharges order={o} charges={charges[o.order_id]}
                      onChange={(c) => setCharges(prev => ({ ...prev, [o.order_id]: [...(prev[o.order_id] || []).filter(x => x.id !== c.id), c].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) }))} />
                  )}
                </div>
              )
            })}
            {ordered.length > 0 && onOpenOrders && (
              <button onClick={onOpenOrders} style={{ marginTop: '14px', background: 'none', border: 'none', padding: 0, color: 'var(--a-green)', textDecoration: 'underline', cursor: 'pointer', fontSize: '13px', fontFamily: 'inherit' }}>Open the full Orders tab</button>
            )}
            </>)}
          </div>

          {ordered.length > 0 && (
            <div style={card}>
              {heading('windows', 'Delivery windows')}
              {!closed.windows && ordered.map(o => (
                <div key={o.order_id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '12px', padding: '6px 0', borderTop: '1px solid var(--a-hair)', fontSize: '13px' }}>
                  <span style={{ color: 'var(--a-ink)' }}>{o.name}{o.delivery_notes && <span style={{ display: 'block', color: 'var(--a-gold-ink)', fontSize: '12px' }}>{o.delivery_notes}</span>}</span>
                  <span style={{ color: 'var(--a-green)', fontWeight: '600', textAlign: 'right', lineHeight: 1.4 }}>{summarizeWindows(o.delivery_time_slot) || '—'}</span>
                </div>
              ))}
            </div>
          )}

          {away.length > 0 && (
            <div style={card}>
              {heading('away', `Away this week (${away.length})`)}
              {!closed.away && away.map(p => (
                <div key={p.id} style={{ padding: '8px 0', borderTop: '1px solid var(--a-hair)', fontSize: '14px', color: 'var(--a-ink)' }}>
                  {displayName(p)} <span style={{ color: 'var(--a-gold-ink)', fontSize: '12px' }}>· ✈ {p.awayText}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
