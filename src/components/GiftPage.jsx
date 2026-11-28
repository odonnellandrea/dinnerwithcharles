import React, { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { CARD_PRICE } from '../lib/pricing'
import { GIFT_OCCASIONS, giftOccasion, GIFT_PACKAGES, GIFT_PROMO_ENDS_LABEL, giftPromoActive, giftSavings, giftPackagePrice, giftMondays, giftDateLabel, looksLikeManhattan, isValidEmail } from '../lib/gift'
import '../styles/landing.css'

// dinnerwithcharles.com/gift: the holiday gift page the Instagram and Facebook ads land on.
// No sign-in. The request is saved to gift_requests (insert only; the visitor can't read it back)
// and the notify-gift function emails the admin and the buyer.

const EMPTY = {
  weeks: 3,
  buyerName: '', buyerEmail: '', buyerPhone: '',
  recipientName: '', address: '', apartment: '', buildingNotes: '', recipientPhone: '',
  allergies: '', firstDelivery: '', giftNote: '', anythingElse: ''
}

const money = (n) => `$${Number(n).toLocaleString('en-US')}`

export default function GiftPage() {
  const promo = giftPromoActive()
  const mondays = useMemo(() => giftMondays(), [])
  const [form, setForm] = useState({ ...EMPTY, firstDelivery: mondays[0] || '' })
  // Which story the page tells: the tab, or ?for=care|food from an ad link
  const [occasionKey, setOccasionKey] = useState(() => giftOccasion(new URLSearchParams(window.location.search).get('for')).key)
  const occasion = giftOccasion(occasionKey)
  useEffect(() => {
    const prevTitle = document.title
    const meta = document.querySelector('meta[name="description"]'); const prevDesc = meta?.getAttribute('content')
    document.title = 'Gift a Package of Chef-Cooked Dinners in Manhattan | Dinner with Charles'
    meta?.setAttribute('content', 'Give 2, 3 or 4 weeks of chef-cooked dinners, delivered every Monday anywhere in Manhattan. For new parents, busy seasons, or anyone who loves good food.')
    return () => { document.title = prevTitle; if (prevDesc != null) meta?.setAttribute('content', prevDesc) }
  }, [])
  const [errors, setErrors] = useState({})
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)
  const [failed, setFailed] = useState('')

  const set = (field) => (e) => {
    const value = e?.target ? e.target.value : e
    setForm(f => ({ ...f, [field]: value }))
    if (errors[field]) setErrors(err => { const next = { ...err }; delete next[field]; return next })
  }

  const validate = () => {
    const err = {}
    const need = (field, label) => { if (!String(form[field] || '').trim()) err[field] = `Please add ${label}.` }
    need('buyerName', 'your name')
    if (!String(form.buyerEmail).trim()) err.buyerEmail = 'Please add your email address, so we can confirm the details with you.'
    else if (!isValidEmail(form.buyerEmail)) err.buyerEmail = 'That email address doesn’t look quite right.'
    need('buyerPhone', 'your phone number')
    need('recipientName', 'the recipient’s name')
    if (!String(form.address).trim()) err.address = 'Please add the delivery address.'
    else if (!looksLikeManhattan(form.address)) err.address = 'We deliver within Manhattan for now. If this address is in Manhattan, please include the ZIP code and we’ll take it from there.'
    need('recipientPhone', 'the recipient’s phone number')
    if (!String(form.allergies).trim()) err.allergies = 'Please tell us about any allergies or dietary needs, or write “none”.'
    if (!form.firstDelivery) err.firstDelivery = 'Please choose the first delivery Monday.'
    return err
  }

  const submit = async (e) => {
    e.preventDefault()
    const err = validate()
    setErrors(err)
    if (Object.keys(err).length) {
      const first = document.querySelector('.gift-field.has-error')
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    setSending(true); setFailed('')
    const id = crypto.randomUUID()
    const row = {
      id,
      occasion: occasionKey,
      package_weeks: Number(form.weeks),
      promo_savings: giftSavings(form.weeks),
      buyer_name: form.buyerName.trim(),
      buyer_email: form.buyerEmail.trim().toLowerCase(),
      buyer_phone: form.buyerPhone.trim(),
      recipient_name: form.recipientName.trim(),
      recipient_address: form.address.trim(),
      recipient_apartment: form.apartment.trim() || null,
      recipient_building_notes: form.buildingNotes.trim() || null,
      recipient_phone: form.recipientPhone.trim(),
      allergies: form.allergies.trim(),
      first_delivery: form.firstDelivery,
      gift_note: form.giftNote.trim() || null,
      anything_else: form.anythingElse.trim() || null
    }
    const { error } = await supabase.from('gift_requests').insert(row)
    if (error) {
      console.error('Gift request failed:', error)
      setFailed('Something went wrong on our side and the request didn’t go through. Please try again in a moment, or write to us at info@dinnerwithcharles.com and we’ll take care of it personally.')
      setSending(false)
      return
    }
    // Emails to us and to the buyer. Best effort: the request is saved and on the admin page either way.
    fetch('/.netlify/functions/notify-gift', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
      .catch(err => console.error('Gift emails failed:', err))
    // Facebook Pixel: a lead, once the request is in (the Pixel snippet lives in index.html)
    try { if (typeof window.fbq === 'function') window.fbq('track', 'Lead', { content_name: `Gift ${form.weeks}-week package` }) } catch { /* tracking never blocks the thank-you */ }
    setSending(false)
    setDone(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const field = (name, label, input, { hint, optional } = {}) => (
    <div className={`gift-field${errors[name] ? ' has-error' : ''}`}>
      <label htmlFor={`gift-${name}`}>{label}{optional ? <span className="gift-optional"> Optional</span> : <span className="gift-required" aria-hidden="true"> *</span>}</label>
      {hint && <p className="gift-hint">{hint}</p>}
      {input}
      {errors[name] && <p className="gift-error" role="alert">{errors[name]}</p>}
    </div>
  )
  const text = (name, props = {}) => <input id={`gift-${name}`} value={form[name]} onChange={set(name)} {...props} />
  const area = (name, props = {}) => <textarea id={`gift-${name}`} value={form[name]} onChange={set(name)} rows={3} {...props} />

  return (
    <div className="landing gift">
      <header className="landing-header">
        <div className="landing-wrap">
          <a href="/" className="landing-logo" aria-label="Dinner with Charles home"><img src="/Gold Horizontal Logo.png" alt="Dinner with Charles" /></a>
          <div className="landing-header-actions">
            <a className="landing-link" href="/">Home</a>
            <a className="landing-link" href="/menu">This week’s menu</a>
          </div>
        </div>
      </header>

      <section className="gift-hero">
        <div className="landing-wrap">
          <p className="landing-eyebrow">Gift a package</p>
          <div className="gift-tabs" role="tablist" aria-label="Who is it for">
            {GIFT_OCCASIONS.map(o => (
              <button key={o.key} type="button" role="tab" aria-selected={o.key === occasionKey} className={`gift-tab${o.key === occasionKey ? ' is-active' : ''}`} onClick={() => setOccasionKey(o.key)}>{o.tab}</button>
            ))}
          </div>
          <h1 key={occasion.key} className="gift-fade">{occasion.headline}</h1>
          {occasion.body.map((line, i) => <p key={occasion.key + i} className="gift-fade">{line}</p>)}

          {promo && (
            <div className="gift-promo" role="note">
              <p className="gift-promo-eyebrow">Holiday promotion</p>
              <ul>
                {GIFT_PACKAGES.map(p => (
                  <li key={p.weeks}><span>{p.weeks}-week package</span><span>save {money(p.savings)}</span></li>
                ))}
              </ul>
              <p className="gift-promo-ends">Offer ends {GIFT_PROMO_ENDS_LABEL}</p>
            </div>
          )}
          <p className="gift-delivery-line">Delivered Monday anywhere in Manhattan.</p>
        </div>
      </section>

      <section className="gift-form-section">
        <div className="landing-wrap">
          {done ? (
            <div className="gift-thanks">
              <p className="landing-eyebrow">Request received</p>
              <h2>Thank you.</h2>
              <p>We’ll be in touch shortly to confirm the details and arrange payment.</p>
              <p className="gift-thanks-sub">A copy of your request is on its way to {form.buyerEmail.trim()}. If anything changes in the meantime, write to us at <a href="mailto:info@dinnerwithcharles.com">info@dinnerwithcharles.com</a>.</p>
              <a className="landing-btn landing-btn--outline" href="/">Back to Dinner with Charles</a>
            </div>
          ) : (
            <form className="gift-form" onSubmit={submit} noValidate>
              <div className="gift-form-head">
                <p className="landing-eyebrow">Request a gift</p>
                <h2>{occasion.key === 'food' ? 'Tell us who loves to eat.' : 'Tell us who it’s for.'}</h2>
                <p>Share a few details and we’ll be in touch to confirm everything and arrange payment. Nothing is charged today.</p>
              </div>

              <fieldset className="gift-group">
                <legend>The package</legend>
                <div className="gift-packages" role="radiogroup" aria-label="Package">
                  {GIFT_PACKAGES.map(p => {
                    const savings = giftSavings(p.weeks)
                    const price = giftPackagePrice(p.weeks)
                    const active = Number(form.weeks) === p.weeks
                    return (
                      <button type="button" key={p.weeks} role="radio" aria-checked={active} className={`gift-package${active ? ' is-active' : ''}`} onClick={() => set('weeks')(p.weeks)}>
                        <span className="gift-package-name">{p.weeks} weeks</span>
                        <span className="gift-package-desc">{p.weeks} Monday deliveries, each with 3 entrées and 2 sides</span>
                        <span className="gift-package-price">
                          {savings > 0 ? <><s>{money(price)}</s> {money(price - savings)}<em>save {money(savings)}</em></> : money(price)}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="gift-hint">{money(CARD_PRICE)} a week, plus tax. Each dish serves two to three.</p>
              </fieldset>

              <fieldset className="gift-group">
                <legend>About you</legend>
                {field('buyerName', 'Your name', text('buyerName', { autoComplete: 'name' }))}
                {field('buyerEmail', 'Your email', text('buyerEmail', { type: 'email', autoComplete: 'email', inputMode: 'email' }))}
                {field('buyerPhone', 'Your phone', text('buyerPhone', { type: 'tel', autoComplete: 'tel', inputMode: 'tel' }))}
              </fieldset>

              <fieldset className="gift-group">
                <legend>The recipient</legend>
                {field('recipientName', 'Their name', text('recipientName'))}
                {field('address', 'Delivery address in Manhattan', text('address', { autoComplete: 'off', placeholder: 'Street address, New York, NY 100xx' }))}
                {field('apartment', 'Apartment or floor', text('apartment'), { optional: true })}
                {field('buildingNotes', 'Doorman or building notes', area('buildingNotes', { rows: 2, placeholder: 'Doorman building, leave with front desk, buzzer code…' }), { optional: true })}
                {field('recipientPhone', 'Their phone', text('recipientPhone', { type: 'tel', inputMode: 'tel' }), { hint: 'So our courier can reach them on delivery day.' })}
              </fieldset>

              <fieldset className="gift-group gift-group--important">
                <legend>Allergies and dietary needs</legend>
                {field('allergies', 'Allergies and dietary needs of their household', area('allergies', { rows: 4, placeholder: 'Any allergies, intolerances or foods to avoid. If there are none, please write “none”.' }), { hint: 'This matters most of all. We cook around it for every delivery.' })}
              </fieldset>

              <fieldset className="gift-group">
                <legend>The first delivery</legend>
                {field('firstDelivery', 'First delivery Monday', (
                  <select id="gift-firstDelivery" value={form.firstDelivery} onChange={set('firstDelivery')}>
                    {mondays.map(d => <option key={d} value={d}>{giftDateLabel(d)}</option>)}
                  </select>
                ), { hint: 'Deliveries arrive on Mondays. The first can be as soon as Monday, December 7.' })}
              </fieldset>

              <fieldset className="gift-group">
                <legend>A personal touch</legend>
                {field('giftNote', 'A note for the gift card', area('giftNote', { rows: 3, placeholder: 'We’ll write it out by hand and tuck it into the first delivery.' }), { optional: true })}
                {field('anythingElse', 'Anything else we should know', area('anythingElse', { rows: 3 }), { optional: true })}
              </fieldset>

              {failed && <p className="gift-error gift-error--big" role="alert">{failed}</p>}
              <div className="gift-submit">
                <button type="submit" className="landing-btn" disabled={sending}>{sending ? 'Sending…' : 'Send gift request'}</button>
                <p className="gift-hint">We’ll be in touch shortly to confirm the details and arrange payment. <span className="gift-required">*</span> Required</p>
              </div>
            </form>
          )}
        </div>
      </section>

      <footer className="landing-footer">
        <div className="landing-wrap">
          <p className="landing-contact" style={{ paddingTop: '40px' }}>Questions about a gift? Write to us at <a href="mailto:info@dinnerwithcharles.com?subject=Gift%20package">info@dinnerwithcharles.com</a>.</p>
        </div>
        <div className="landing-wrap landing-footer-bottom">
          <a href="/" className="landing-logo" aria-label="Dinner with Charles home"><img src="/Gold Horizontal Logo.png" alt="Dinner with Charles" /></a>
        </div>
        <div className="landing-wrap landing-footer-copy">
          <small>© {new Date().getFullYear()} Dinner with Charles</small>
        </div>
      </footer>
    </div>
  )
}
