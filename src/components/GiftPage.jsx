import React, { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { CARD_PRICE } from '../lib/pricing'
import { GIFT_COPY, GIFT_OCCASIONS, readUtm, giftTotal, GIFT_DELIVERY_PER_WEEK, GIFT_USE_WITHIN, GIFT_PACKAGES, GIFT_PROMO_ENDS_LABEL, giftPromoActive, giftSavings, giftPackagePrice, giftMondays, giftDateLabel, looksLikeManhattan, isValidEmail } from '../lib/gift'
import '../styles/landing.css'

// dinnerwithcharles.com/gift: the holiday gift page the Instagram and Facebook ads land on.
// No sign-in. The request is saved to gift_requests (insert only; the visitor can't read it back),
// then Stripe Checkout takes the payment; the stripe-webhook marks it paid and emails us and the buyer.

const EMPTY = {
  weeks: 3,
  buyerName: '', buyerEmail: '', buyerPhone: '',
  recipientName: '', recipientEmail: '', address: '', apartment: '', buildingNotes: '', recipientPhone: '', occasion: '',
  allergies: '', firstDelivery: '', giftNote: '', anythingElse: ''
}

const money = (n) => `$${Number(n).toLocaleString('en-US')}`
const NOTE_ALLERGIES = 'We do our best to accommodate every allergy and restriction. In some severe cases we may not be able to, and we’ll let you know before anything is cooked.'

export default function GiftPage() {
  const promo = giftPromoActive()
  const mondays = useMemo(() => giftMondays(), [])
  const [form, setForm] = useState({ ...EMPTY, firstDelivery: mondays[0] || '' })
  // Which ad they came from (utm_* on the link), saved with the request
  const [utm] = useState(() => readUtm())
  useEffect(() => {
    const prevTitle = document.title
    const meta = document.querySelector('meta[name="description"]'); const prevDesc = meta?.getAttribute('content')
    document.title = 'Gift a Package of Chef-Cooked Dinners in Manhattan | Dinner with Charles'
    meta?.setAttribute('content', 'Give 1, 2, 3 or 4 weeks of chef-cooked dinners, delivered every Monday anywhere in Manhattan. For new parents, busy seasons, or anyone who loves good food.')
    return () => { document.title = prevTitle; if (prevDesc != null) meta?.setAttribute('content', prevDesc) }
  }, [])
  const [errors, setErrors] = useState({})
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState('')
  // Back from Stripe: ?paid=<id> (done) or ?pay=<id> (they backed out; offer to try again)
  const [done, setDone] = useState(() => !!new URLSearchParams(window.location.search).get('paid'))
  const [unpaidId, setUnpaidId] = useState(() => new URLSearchParams(window.location.search).get('pay') || '')
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('paid')) {
      try { if (typeof window.fbq === 'function') window.fbq('track', 'Purchase', { currency: 'USD', value: Number(sessionStorage.getItem('dwc_gift_total') || 0) }) } catch { /* tracking never blocks the page */ }
      try { (window.dataLayer = window.dataLayer || []).push({ event: 'purchase', ecommerce: { currency: 'USD', value: Number(sessionStorage.getItem('dwc_gift_total') || 0), items: [{ item_name: 'Gift package', item_category: 'gift' }] } }) } catch { /* same */ }
      window.history.replaceState(null, '', '/gift')
    } else if (params.get('pay')) {
      window.history.replaceState(null, '', '/gift')
    }
  }, [])
  const price = giftTotal(form.weeks, form.firstDelivery, giftSavings(form.weeks))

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
    if (String(form.recipientEmail).trim() && !isValidEmail(form.recipientEmail)) err.recipientEmail = 'That email address doesn’t look quite right.'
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
      occasion: form.occasion || null,
      utm_source: utm.utm_source || null,
      utm_medium: utm.utm_medium || null,
      utm_campaign: utm.utm_campaign || null,
      utm_content: utm.utm_content || null,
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
      recipient_email: form.recipientEmail.trim().toLowerCase() || null,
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
    // Facebook Pixel: a lead the moment the request is saved; the purchase fires when they come back paid
    try { if (typeof window.fbq === 'function') window.fbq('track', 'Lead', { content_name: `Gift ${form.weeks}-week package` }) } catch { /* tracking never blocks the flow */ }
    try { (window.dataLayer = window.dataLayer || []).push({ event: 'gift_lead', package_weeks: Number(form.weeks), value: price.total, currency: 'USD' }) } catch { /* same */ }
    try { sessionStorage.setItem('dwc_gift_total', String(price.total)) } catch { /* fine without it */ }
    await startPayment(id)
  }

  // Stripe Checkout for a saved request. On success Stripe sends them back to /gift?paid=<id>.
  const startPayment = async (id) => {
    setSending(true); setFailed('')
    try {
      const res = await fetch('/.netlify/functions/gift-checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) throw new Error(data.error || 'Could not start the payment')
      window.location.assign(data.url)
      return
    } catch (err) {
      console.error('Gift payment failed to start:', err)
      setUnpaidId(id)
      console.error('Gift checkout failed:', err); setFailed('Your request is saved, but we couldn’t open the payment page. Please try again in a moment, or write to us at info@dinnerwithcharles.com and we’ll arrange it personally.')
    }
    setSending(false)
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
            <a className="landing-link gift-header-menu" href="/sample-menus">Sample menus</a>
            <a className="landing-link" href="/">For yourself</a>
          </div>
        </div>
      </header>

      <section className="gift-hero">
        <div className="landing-wrap">
          <p className="landing-eyebrow">Gift a package</p>
          <h1>{GIFT_COPY.headline}</h1>
          {GIFT_COPY.body.map((line, i) => <p key={i}>{line}</p>)}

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
          <p className="gift-self">Curious what a week looks like? <a href="/sample-menus">See sample menus</a>. Looking for your own table? <a href="/">Learn more about our Weekly Kitchen</a>.</p>
        </div>
      </section>

      <section className="gift-form-section">
        <div className="landing-wrap">
          {done ? (
            <div className="gift-thanks">
              <p className="landing-eyebrow">Gift confirmed</p>
              <h2>Thank you.</h2>
              <p>Your payment is in and their dinners are all set. We’ll reach out to them to welcome them and set everything up; you don’t need to do a thing.</p>
              <p>If you’d like to make any special requests or place the weekly orders for your recipient, please let us know.</p>
              <p className="gift-thanks-sub">A receipt and a copy of the details are on their way to your email. If anything should change, write to us at <a href="mailto:info@dinnerwithcharles.com">info@dinnerwithcharles.com</a>.</p>
              <a className="landing-btn landing-btn--outline" href="/">Back to Dinner with Charles</a>
            </div>
          ) : unpaidId && !failed ? (
            <div className="gift-thanks">
              <p className="landing-eyebrow">One step left</p>
              <h2>Your request is saved.</h2>
              <p>The payment didn’t go through, so the gift isn’t confirmed yet. You can finish it now, and nothing is charged until Stripe says the payment is complete.</p>
              <button type="button" className="landing-btn" disabled={sending} onClick={() => startPayment(unpaidId)}>{sending ? 'Opening payment…' : 'Finish payment'}</button>
              <p className="gift-thanks-sub" style={{ marginTop: '20px' }}>Rather settle another way? Write to us at <a href="mailto:info@dinnerwithcharles.com">info@dinnerwithcharles.com</a> and we’ll arrange it personally.</p>
            </div>
          ) : (
            <form className="gift-form" onSubmit={submit} noValidate>
              <div className="gift-form-head">
                <p className="landing-eyebrow">Request a gift</p>
                <h2>Tell us who it’s for.</h2>
                <p>Share a few details, then pay securely by card on the next screen. We’ll reach out to them to welcome them and set everything up. If you’d like to make any special requests or place the weekly orders for your recipient, please let us know.</p>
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
                        <span className="gift-package-name">{p.weeks} week{p.weeks === 1 ? '' : 's'}</span>
                        <span className="gift-package-desc">{p.weeks === 1 ? 'One Monday delivery of 3 entrées and 2 sides' : `${p.weeks} Monday deliveries, each with 3 entrées and 2 sides`}</span>
                        <span className="gift-package-price">
                          {savings > 0 ? <><s>{money(price)}</s> {money(price - savings)}<em>save {money(savings)}</em></> : money(price)}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="gift-hint">{money(CARD_PRICE)} a week, plus {money(GIFT_DELIVERY_PER_WEEK)} a week for delivery anywhere in Manhattan. Each dish serves two to three. The weeks are theirs to use within {GIFT_USE_WITHIN} of the first delivery.</p>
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
                {field('recipientEmail', 'Their email', text('recipientEmail', { type: 'email', inputMode: 'email', autoComplete: 'off' }), { optional: true, hint: 'We’ll use it to set up their account and send the weekly menu. Leave it blank if you’d rather we ask you first.' })}
                {field('occasion', 'The occasion', (
                  <select id="gift-occasion" value={form.occasion} onChange={set('occasion')}>
                    <option value="">Choose one, if you like</option>
                    {GIFT_OCCASIONS.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                ), { optional: true })}
              </fieldset>

              <fieldset className="gift-group gift-group--important">
                <legend>Allergies and dietary needs</legend>
                {field('allergies', 'Allergies and dietary needs of their household', area('allergies', { rows: 4, placeholder: 'Any allergies, intolerances or foods to avoid. If there are none, please write “none”.' }), { hint: NOTE_ALLERGIES })}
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
                {field('giftNote', 'A personal note for them', area('giftNote', { rows: 3, placeholder: 'We’ll write it out by hand and tuck it into the first delivery.' }), { optional: true })}
                {field('anythingElse', 'Anything else we should know', area('anythingElse', { rows: 3 }), { optional: true })}
              </fieldset>

              {failed && <p className="gift-error gift-error--big" role="alert">{failed}</p>}
              <div className="gift-total">
                <div><span>{form.weeks}-week package</span><span>{money(price.listPrice)}</span></div>
                {price.savings > 0 && <div className="gift-total-save"><span>Holiday savings</span><span>−{money(price.savings)}</span></div>}
                <div><span>Delivery ({money(GIFT_DELIVERY_PER_WEEK)} a week, anywhere in Manhattan)</span><span>{money(price.delivery)}</span></div>
                {price.tax > 0 && <div><span>NY sales tax{price.taxedWeeks < price.weeks ? ` (${price.taxedWeeks} of ${price.weeks} weeks)` : ''}</span><span>${price.tax.toFixed(2)}</span></div>}
                <div className="gift-total-due"><span>Total today</span><span>${price.total.toFixed(2)}</span></div>
              </div>
              <div className="gift-submit">
                <button type="submit" className="landing-btn" disabled={sending}>{sending ? 'Opening payment…' : 'Continue to payment'}</button>
                <p className="gift-hint">Paid securely by card through Stripe. Apple Pay and Google Pay work too. The weeks are used within {GIFT_USE_WITHIN} of the first delivery. <span className="gift-required">*</span> Required</p>
              </div>
            </form>
          )}
        </div>
      </section>

      <section className="gift-self-block">
        <div className="landing-wrap">
          <p className="landing-eyebrow">For your own table</p>
          <h2>Rather have it yourself?</h2>
          <p>Our Weekly Kitchen is the same food, every Monday: three entrées and two sides for your household, chosen from a new menu each week. How it works, pricing and how to join are all on our home page.</p>
          <div className="gift-self-actions">
            <a className="landing-btn" href="/">Learn more</a>
            <a className="landing-btn landing-btn--outline" href="/sample-menus">See sample menus</a>
          </div>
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
