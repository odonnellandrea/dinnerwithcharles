import React, { useState } from 'react'
import { supabase } from '../lib/supabase'

// Shown once to a customer whose account we made for them (a gift recipient): the food questions
// from the join form, prefilled with what the buyer told us, so the kitchen cooks around the right
// things from the first week. Saving clears users.intake_pending.
const QUESTIONS = [
  ['allergies', 'Allergies', 'Anything anyone in the household must not eat. We do our best to accommodate every allergy and restriction. In some severe cases we may not be able to, and we’ll let you know before anything is cooked.', true],
  ['health_restrictions', 'Health restrictions', 'Low sodium, pregnancy, diabetes, anything we should cook around.', false],
  ['preference_restrictions', 'Things you’d rather not eat', 'Vegetarian, no shellfish, no lamb…', false],
  ['protein_preferences', 'Proteins you love', '', false],
  ['flavor_tolerance', 'Spice and flavour', 'Mild, medium, adventurous?', false],
  ['kids_eating', 'Do children eat with you?', 'Ages help us portion and season.', false],
  ['kids_quirks', 'Their likes and dislikes', '', false],
  ['reheating_preference', 'How you’ll reheat', 'Oven, stovetop, microwave, air fryer…', false],
  ['anything_else', 'Anything else', '', false]
]

export default function IntakePrompt({ user, profile, onDone }) {
  const [form, setForm] = useState(() => Object.fromEntries(QUESTIONS.map(([k]) => [k, profile?.[k] || ''])))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const first = profile?.first_name || String(profile?.name || '').split(' ')[0] || ''
  const from = String(profile?.heard_about_detail || '').replace(/^Gift from /, '').replace(/\s*\([^)]*\)\s*$/, '')

  const save = async () => {
    if (!String(form.allergies).trim()) { setError('Please tell us about allergies, or write “none”.'); return }
    setSaving(true); setError('')
    const changes = { ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, String(v).trim() || null])), intake_pending: false }
    const { error: err } = await supabase.from('users').update(changes).eq('id', user.id)
    setSaving(false)
    if (err) { setError('Could not save: ' + err.message); return }
    onDone()
  }

  const input = { width: '100%', boxSizing: 'border-box', padding: '12px', border: '1px solid var(--a-border)', background: 'var(--a-cream)', color: 'var(--a-ink)', fontSize: '15px', fontFamily: 'inherit', borderRadius: '6px' }
  return (
    <div style={{ background: 'var(--a-surface)', padding: '28px 24px', border: '1px solid var(--a-border)', borderTop: '4px solid var(--a-green)' }}>
      <p style={{ margin: '0 0 8px 0', fontSize: '11px', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--a-gold)', fontWeight: '600' }}>Welcome</p>
      <h2 style={{ color: 'var(--a-green)', margin: '0 0 12px 0', fontSize: '24px' }}>{first ? `Welcome to the table, ${first}.` : 'Welcome to the table.'}</h2>
      <p style={{ margin: '0 0 20px 0', color: 'var(--a-muted)', fontSize: '15px', lineHeight: 1.6 }}>
        {from ? `${from} set up your account and told us a little about you. ` : 'We set up your account from the details we were given. '}
        Please take a minute to check these so we cook around the right things from your first week. You can change any of it later under Settings.
      </p>
      {QUESTIONS.map(([key, label, hint, required]) => (
        <div key={key} style={{ marginBottom: '16px' }}>
          <label htmlFor={`intake-${key}`} style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: 'var(--a-green)', marginBottom: '4px' }}>{label}{required && <span style={{ color: 'var(--a-gold)' }}> *</span>}</label>
          {hint && <p style={{ margin: '0 0 6px 0', fontSize: '13px', color: 'var(--a-muted)' }}>{hint}</p>}
          <textarea id={`intake-${key}`} rows={key === 'allergies' ? 3 : 2} value={form[key]} onChange={e => { setForm(f => ({ ...f, [key]: e.target.value })); setError('') }} style={input} />
        </div>
      ))}
      <div style={{ padding: '12px 14px', background: 'var(--a-cream)', border: '1px solid var(--a-border)', marginBottom: '20px', fontSize: '14px', color: 'var(--a-muted)', lineHeight: 1.6 }}>
        <strong style={{ color: 'var(--a-green)' }}>Delivering to:</strong> {[profile?.delivery_address, profile?.apartment].filter(Boolean).join(', ') || 'no address yet'}{profile?.delivery_phone ? ` · ${profile.delivery_phone}` : ''}. Change it any time under Settings.
      </div>
      {error && <p style={{ margin: '0 0 12px 0', color: 'var(--a-bad-ink)', fontSize: '14px' }}>{error}</p>}
      <button onClick={save} disabled={saving} style={{ width: '100%', padding: '14px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', fontSize: '15px', fontWeight: '600', cursor: saving ? 'wait' : 'pointer', fontFamily: 'inherit' }}>{saving ? 'Saving…' : 'Save and see the menu'}</button>
    </div>
  )
}
