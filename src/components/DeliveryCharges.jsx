import React, { useState } from 'react'
import { supabase } from '../lib/supabase'
import { deliveryChargeQuote } from '../lib/pricing'

// The Monday add-on: charge a customer for the Uber/courier cost after delivery. Each charge is its own
// line (kept apart from the order for accounting), has its own Stripe card link that includes the card
// processing fee, and can be texted, copied or emailed. Zelle or cash pays cost + tax only.
const dollars = (cents) => `$${(cents / 100).toFixed(2)}`
const KIND = { uber: 'Uber delivery', delivery: 'Delivery fee', other: 'Delivery charge' }
const quiet = { background: 'none', border: 'none', padding: 0, color: 'var(--a-quiet)', textDecoration: 'underline', cursor: 'pointer', fontSize: '12px', fontFamily: 'inherit' }
const primary = { padding: '5px 12px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', cursor: 'pointer', fontSize: '12px', fontWeight: '600', fontFamily: 'inherit' }

async function callCharge(body) {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch('/.netlify/functions/charge-create', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify(body) })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `Request failed (${res.status})`)
  return out
}

export const chargeMessage = (charge, order) => {
  const q = deliveryChargeQuote(charge.pretax_cents, charge.delivery_date)
  const first = String(order.name || '').trim().split(/\s+/)[0]
  const hi = first && !first.includes('@') ? `Hi ${first}, ` : 'Hi, '
  return `${hi}the Uber for your Dinner with Charles delivery cost ${dollars(q.zelle_total_cents)} with tax. ` +
    (charge.pay_url
      ? `Pay by card (${dollars(q.card_total_cents)} with the card fee): ${charge.pay_url} or send ${dollars(q.zelle_total_cents)} by Zelle or cash. Thank you!`
      : `Please send ${dollars(q.zelle_total_cents)} by Zelle or cash. Thank you!`)
}

export const smsLink = (phone, text) => {
  const digits = String(phone || '').replace(/[^\d+]/g, '')
  const apple = /iPhone|iPad|Macintosh/.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)
  return `sms:${digits}${apple ? '&' : '?'}body=${encodeURIComponent(text)}`
}

export default function DeliveryCharges({ order, charges, onChange }) {
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const live = (charges || []).filter(c => c.status !== 'void')
  const run = async (label, fn) => {
    setBusy(label); setNote('')
    try { await fn() } catch (err) { setNote(err.message) } finally { setBusy('') }
  }
  const create = () => run('create', async () => {
    const answer = window.prompt(`What did the Uber / courier cost for ${order.name}, before tax?\nEnter dollars, like 14.50. Sales tax and the card fee are added for you.`)
    if (answer === null) return
    const cents = Math.round(parseFloat(String(answer).replace(/[$,\s]/g, '')) * 100)
    if (!Number.isFinite(cents) || cents <= 0) throw new Error('Enter the cost as a number, like 14.50')
    const out = await callCharge({ action: 'create', order_id: order.order_id, amount_cents: cents, kind: 'uber' })
    if (out.warning) setNote(out.warning)
    onChange(out.charge)
  })
  const update = (label, body) => run(label, async () => {
    const out = await callCharge(body)
    if (out.charge) onChange(out.charge)
    if (out.charge?.status === 'paid') setNote('Paid by card.')
    else if (body.action === 'sync') setNote('Not paid yet.')
  })
  const copy = (c) => run('copy', async () => { await navigator.clipboard.writeText(chargeMessage(c, order)); setNote('Message copied.') })
  const email = (c, to) => run('email', async () => { const out = await callCharge({ action: 'email', charge_id: c.id, to }); setNote(`Emailed ${out.sent_to}.`) })
  const markPaid = (c) => run('paid', async () => {
    const q = deliveryChargeQuote(c.pretax_cents, c.delivery_date)
    const method = (window.prompt('How did they pay? Type zelle or cash.', 'zelle') || '').trim().toLowerCase()
    if (!method) return
    if (!['zelle', 'cash'].includes(method)) throw new Error('Type zelle or cash')
    const amt = window.prompt(`Amount received? (cost plus tax is ${dollars(q.zelle_total_cents)})`, (q.zelle_total_cents / 100).toFixed(2))
    if (amt === null) return
    const cents = Math.round(parseFloat(String(amt).replace(/[$,\s]/g, '')) * 100)
    if (!Number.isFinite(cents) || cents <= 0) throw new Error('Enter the amount as a number')
    const row = { status: 'paid', method, paid_via: 'manual', paid_at: new Date().toISOString(), total_cents: cents }
    const { error } = await supabase.from('order_charges').update(row).eq('id', c.id)
    if (error) throw new Error(error.message)
    onChange({ ...c, ...row })
  })
  const voidIt = (c) => { if (window.confirm('Cancel this charge? The card link stops working.')) update('void', { action: 'void', charge_id: c.id }) }

  return (
    <div style={{ marginTop: '8px' }}>
      {live.map(c => {
        const q = deliveryChargeQuote(c.pretax_cents, c.delivery_date)
        const paid = c.status === 'paid'
        return (
          <div key={c.id} style={{ marginTop: '6px', padding: '8px 10px', background: paid ? 'var(--a-good-bg)' : 'var(--a-warn-bg)', fontSize: '12px', color: 'var(--a-ink)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <strong>{KIND[c.kind] || KIND.other}</strong>
              <span>{paid ? `Paid ${dollars(c.total_cents || 0)} by ${c.method}` : 'Unpaid'}</span>
            </div>
            <div style={{ color: 'var(--a-muted)', marginTop: '2px' }}>
              {dollars(q.pretax_cents)} + {dollars(q.tax_cents)} tax = {dollars(q.zelle_total_cents)} by Zelle or cash · {dollars(q.card_total_cents)} by card (includes {dollars(q.fee_cents)} card fee)
            </div>
            {!paid && (
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '6px', alignItems: 'center' }}>
                {order.phone
                  ? <a href={smsLink(order.phone, chargeMessage(c, order))} style={{ ...primary, textDecoration: 'none', display: 'inline-block' }}>Text link</a>
                  : <span style={{ color: 'var(--a-muted)' }}>No phone number on file</span>}
                <button onClick={() => copy(c)} style={quiet}>Copy message</button>
                <button onClick={() => email(c, 'customer')} disabled={!!busy} style={quiet}>Email customer</button>
                <button onClick={() => email(c, 'me')} disabled={!!busy} style={quiet}>Email me a test</button>
                <button onClick={() => markPaid(c)} disabled={!!busy} style={quiet}>Mark paid (Zelle/cash)</button>
                {c.stripe_session_id && <button onClick={() => update('sync', { action: 'sync', charge_id: c.id })} disabled={!!busy} style={quiet}>Check payment</button>}
                <button onClick={() => update('link', { action: 'link', charge_id: c.id })} disabled={!!busy} style={quiet}>{c.pay_url ? 'New card link' : 'Make card link'}</button>
                <button onClick={() => voidIt(c)} disabled={!!busy} style={quiet}>Cancel charge</button>
              </div>
            )}
          </div>
        )
      })}
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginTop: '6px' }}>
        <button onClick={create} disabled={!!busy} style={quiet}>{busy === 'create' ? 'Working…' : 'Charge delivery fee'}</button>
        {note && <span style={{ fontSize: '12px', color: 'var(--a-muted)' }}>{note}</span>}
      </div>
    </div>
  )
}
