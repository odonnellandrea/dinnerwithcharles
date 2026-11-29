import React, { useState } from 'react'
import { supabase } from '../lib/supabase'
import { giftDateLabel } from '../lib/gift'
import { CARD_PRICE } from '../lib/pricing'

// Admin: gift requests from /gift, newest first, with a status to move each one along.
const STATUSES = [['new', 'New'], ['paid', 'Paid'], ['contacted', 'Contacted'], ['confirmed', 'Confirmed'], ['declined', 'Declined']]
const money = (n) => `$${Number(n || 0).toLocaleString('en-US')}`

export default function GiftRequests({ requests, customers = [], loading, error, onChanged }) {
  const [filter, setFilter] = useState('open')
  const [noteDraft, setNoteDraft] = useState({})
  const [linking, setLinking] = useState({}) // request id -> chosen customer email
  const approved = customers.filter(c => c.approval_status === 'approved' && c.email).slice().sort((a, b) => String(a.first_name || a.email).localeCompare(String(b.first_name || b.email)))

  // The gift becomes credit on the recipient's account: one full week's price per week bought, so it
  // covers their weekly order whichever way they'd normally pay. Delivery is included in a gift, so
  // set their messenger fee to $0 on their card while it runs.
  // One tap: their sign-in, profile, credit and welcome email, all from the gift
  const [welcoming, setWelcoming] = useState({})
  const createAccount = async (r) => {
    if (!window.confirm(`Create an account for ${r.recipient_name} at ${r.recipient_email}, put ${r.package_weeks} weeks of credit on it, and email them the welcome?`)) return
    setWelcoming(w => ({ ...w, [r.id]: true }))
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/.netlify/functions/gift-welcome', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify({ id: r.id }) })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) { alert(body.error || `Could not create the account (${res.status})`); return }
      alert(`Done. ${r.recipient_name}'s account is ready and the welcome email is on its way to ${body.email}. Remember to set their messenger fee to $0 if they're outside the walking range.`)
      onChanged()
    } catch (err) { alert('Could not create the account: ' + err.message) }
    finally { setWelcoming(w => ({ ...w, [r.id]: false })) }
  }

  const linkToCustomer = async (r) => {
    const email = linking[r.id]
    if (!email) { alert('Choose the recipient’s account first.'); return }
    const cents = r.package_weeks * CARD_PRICE * 100
    if (!window.confirm(`Put ${r.package_weeks} weeks of credit ($${(cents / 100).toFixed(0)}) on ${email}? Each week they order will draw one week from it.`)) return
    const { error: creditError } = await supabase.from('referral_credits').insert({ owner_email: email.toLowerCase(), amount_cents: cents, note: `Gift from ${r.buyer_name}: ${r.package_weeks} weeks for ${r.recipient_name}` })
    if (creditError) { alert('Could not add the credit: ' + creditError.message); return }
    const { error: err } = await supabase.from('gift_requests').update({ status: 'confirmed', linked_email: email.toLowerCase() }).eq('id', r.id)
    if (err) { alert('Credit added, but could not update the request: ' + err.message); return }
    onChanged()
  }

  const shown = requests.filter(r => filter === 'all' ? true : filter === 'open' ? r.status !== 'declined' && r.status !== 'confirmed' : r.status === filter)
  const paidLine = (r) => r.paid_at ? `Paid $${((r.amount_cents || 0) / 100).toFixed(2)} by card` : r.status === 'new' ? 'Not paid: they didn’t finish the card payment' : null

  const setStatus = async (r, status) => {
    const { error: err } = await supabase.from('gift_requests').update({ status }).eq('id', r.id)
    if (err) { alert('Could not save: ' + err.message); return }
    onChanged()
  }
  const saveNote = async (r) => {
    const admin_note = (noteDraft[r.id] ?? r.admin_note ?? '').trim() || null
    const { error: err } = await supabase.from('gift_requests').update({ admin_note }).eq('id', r.id)
    if (err) { alert('Could not save the note: ' + err.message); return }
    setNoteDraft(d => { const n = { ...d }; delete n[r.id]; return n })
    onChanged()
  }

  const chip = (key, label) => (
    <button key={key} onClick={() => setFilter(key)} style={{ padding: '6px 12px', border: '1px solid var(--a-border)', background: filter === key ? 'var(--a-green)' : 'var(--a-surface)', color: filter === key ? 'var(--a-cream)' : 'var(--a-ink)', cursor: 'pointer', fontSize: '13px', fontFamily: 'inherit' }}>{label}</button>
  )
  const line = (label, value) => value ? (
    <p style={{ margin: '4px 0', fontSize: '14px', color: 'var(--a-ink)', lineHeight: 1.5 }}><span style={{ color: 'var(--a-muted)' }}>{label}:</span> {value}</p>
  ) : null

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
        <h2 style={{ color: 'var(--a-green)', margin: 0, fontSize: '22px' }}>Gift requests</h2>
        <a href="/gift" target="_blank" rel="noreferrer" style={{ fontSize: '13px', color: 'var(--a-quiet)', textDecoration: 'underline' }}>Open the gift page</a>
      </div>
      <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: 'var(--a-muted)', lineHeight: 1.6 }}>From dinnerwithcharles.com/gift. Buyers pay by card on the page; a paid gift arrives by email at info@. Reach out to the recipient, get them signed up and approved, then link the gift to their account here.</p>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '18px' }}>
        {chip('open', `Open (${requests.filter(r => r.status === 'new' || r.status === 'contacted' || r.status === 'paid').length})`)}
        {chip('confirmed', 'Confirmed')}
        {chip('declined', 'Declined')}
        {chip('all', `All (${requests.length})`)}
      </div>
      {loading && <p style={{ color: 'var(--a-muted)' }}>Loading…</p>}
      {error && <p style={{ color: 'var(--a-bad-ink)' }}>{error}</p>}
      {!loading && !error && shown.length === 0 && <p style={{ color: 'var(--a-muted)', fontSize: '14px' }}>Nothing here yet.</p>}
      {shown.map(r => {
        const open = r.status === 'new' || r.status === 'contacted' || r.status === 'paid'
        return (
          <div key={r.id} style={{ background: 'var(--a-surface)', border: `1px solid ${r.status === 'new' ? 'var(--a-gold)' : 'var(--a-border)'}`, padding: '18px 20px', marginBottom: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div>
                {paidLine(r) && <p style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: '600', color: r.paid_at ? 'var(--a-green)' : 'var(--a-bad-ink)' }}>{paidLine(r)}</p>}
                <p style={{ margin: 0, fontSize: '16px', fontWeight: '600', color: 'var(--a-ink)' }}>{r.recipient_name} <span style={{ fontWeight: '400', color: 'var(--a-muted)' }}>· a gift from {r.buyer_name}</span></p>
                <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--a-muted)' }}>
                  {r.occasion ? `${r.occasion} · ` : ''}{r.package_weeks}-week package{Number(r.promo_savings) > 0 ? ` · holiday savings ${money(r.promo_savings)}` : ''} · first delivery {giftDateLabel(r.first_delivery)} · asked {new Date(r.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                </p>
              </div>
              <select value={r.status} onChange={e => setStatus(r, e.target.value)} style={{ padding: '7px 10px', border: '1px solid var(--a-border)', background: open ? 'var(--a-warn-bg)' : 'var(--a-surface)', color: 'var(--a-ink)', fontSize: '13px', fontFamily: 'inherit' }}>
                {STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '8px 24px', marginTop: '14px' }}>
              <div>
                <p style={{ margin: '0 0 4px 0', fontSize: '11px', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--a-gold)', fontWeight: '600' }}>Buyer</p>
                {line('Name', r.buyer_name)}
                {line('Email', <a href={`mailto:${r.buyer_email}`} style={{ color: 'var(--a-green)' }}>{r.buyer_email}</a>)}
                {line('Phone', <a href={`tel:${r.buyer_phone}`} style={{ color: 'var(--a-green)' }}>{r.buyer_phone}</a>)}
              </div>
              <div>
                <p style={{ margin: '0 0 4px 0', fontSize: '11px', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--a-gold)', fontWeight: '600' }}>Recipient</p>
                {line('Name', r.recipient_name)}
                {line('Address', [r.recipient_address, r.recipient_apartment].filter(Boolean).join(', '))}
                {line('Building', r.recipient_building_notes)}
                {line('Phone', <a href={`tel:${r.recipient_phone}`} style={{ color: 'var(--a-green)' }}>{r.recipient_phone}</a>)}
                {line('Email', r.recipient_email ? <a href={`mailto:${r.recipient_email}`} style={{ color: 'var(--a-green)' }}>{r.recipient_email}</a> : null)}
              </div>
            </div>
            <div style={{ marginTop: '12px', padding: '10px 12px', background: 'var(--a-warn-bg)', border: '1px solid var(--a-warn-border)' }}>
              <p style={{ margin: 0, fontSize: '14px', color: 'var(--a-warn-ink)', lineHeight: 1.5 }}><strong>Allergies and dietary needs:</strong> {r.allergies || 'none given'}</p>
            </div>
            {(r.utm_source || r.utm_campaign || r.utm_content) && <p style={{ margin: '10px 0 0 0', fontSize: '12px', color: 'var(--a-muted)' }}>Came from: {[r.utm_source, r.utm_medium, r.utm_campaign, r.utm_content].filter(Boolean).join(' · ')}</p>}
            {r.gift_note && <p style={{ margin: '12px 0 0 0', fontSize: '14px', color: 'var(--a-ink)', lineHeight: 1.6 }}><span style={{ color: 'var(--a-muted)' }}>Gift card note:</span> <em>“{r.gift_note}”</em></p>}
            {r.anything_else && <p style={{ margin: '8px 0 0 0', fontSize: '14px', color: 'var(--a-ink)', lineHeight: 1.6 }}><span style={{ color: 'var(--a-muted)' }}>Anything else:</span> {r.anything_else}</p>}

            {r.paid_at && !r.linked_email && r.recipient_email && (
              <div style={{ marginTop: '14px', padding: '12px', border: '1px solid var(--a-green)', background: 'var(--a-cream)' }}>
                <p style={{ margin: '0 0 8px 0', fontSize: '13px', color: 'var(--a-ink)', lineHeight: 1.5 }}><strong>Create their account.</strong> One tap makes {r.recipient_name}’s sign-in at {r.recipient_email}, fills their profile from this gift (address, phone, allergies), puts {r.package_weeks} weeks on as credit, and emails them a welcome with a link to set their password. On first sign-in they’re asked to check their allergies and tastes.</p>
                <button onClick={() => createAccount(r)} disabled={welcoming[r.id]} style={{ padding: '9px 16px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', cursor: welcoming[r.id] ? 'wait' : 'pointer', fontSize: '13px', fontWeight: '600', fontFamily: 'inherit' }}>{welcoming[r.id] ? 'Setting up…' : 'Create their account and send the welcome'}</button>
                <p style={{ margin: '10px 0 0 0', fontSize: '12px', color: 'var(--a-muted)' }}>Already a customer under another email? Use the picker below instead.</p>
              </div>
            )}
            {r.paid_at && !r.linked_email && (
              <div style={{ marginTop: '10px', padding: '12px', border: '1px solid var(--a-border)', background: 'var(--a-surface)' }}>
                <p style={{ margin: '0 0 8px 0', fontSize: '13px', color: 'var(--a-ink)', lineHeight: 1.5 }}><strong>{r.recipient_email ? 'Or link an existing account.' : 'Link to the recipient’s account.'}</strong> {r.recipient_email ? '' : 'The buyer didn’t give their email. '}Once {r.recipient_name} has an approved account, choose it here. The gift goes on as {r.package_weeks} weeks of credit, and set their messenger fee to $0 while it runs (the buyer has paid $10 a week for delivery).</p>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <select value={linking[r.id] || ''} onChange={e => setLinking(l => ({ ...l, [r.id]: e.target.value }))} style={{ flex: 1, minWidth: '200px', padding: '8px 10px', border: '1px solid var(--a-border)', background: 'var(--a-surface)', color: 'var(--a-ink)', fontSize: '13px', fontFamily: 'inherit' }}>
                    <option value="">Choose their account…</option>
                    {approved.map(c => <option key={c.id} value={c.email}>{[c.first_name, c.last_name].filter(Boolean).join(' ') || c.email} · {c.email}</option>)}
                  </select>
                  <button onClick={() => linkToCustomer(r)} style={{ padding: '8px 14px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', cursor: 'pointer', fontSize: '13px', fontWeight: '600', fontFamily: 'inherit' }}>Link and add credit</button>
                </div>
              </div>
            )}
            {r.linked_email && <p style={{ margin: '12px 0 0 0', fontSize: '13px', color: 'var(--a-green)' }}>Linked to {r.linked_email} as {r.package_weeks} weeks of credit.</p>}
            <div style={{ display: 'flex', gap: '8px', marginTop: '14px', alignItems: 'center' }}>
              <input value={noteDraft[r.id] ?? r.admin_note ?? ''} onChange={e => setNoteDraft(d => ({ ...d, [r.id]: e.target.value }))} placeholder="Your note (paid by Zelle, spoke on the phone…)" style={{ flex: 1, padding: '8px 10px', border: '1px solid var(--a-border)', background: 'var(--a-cream)', color: 'var(--a-ink)', fontSize: '13px', fontFamily: 'inherit' }} />
              {noteDraft[r.id] !== undefined && noteDraft[r.id] !== (r.admin_note ?? '') && (
                <button onClick={() => saveNote(r)} style={{ padding: '8px 14px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', cursor: 'pointer', fontSize: '13px', fontFamily: 'inherit' }}>Save</button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
