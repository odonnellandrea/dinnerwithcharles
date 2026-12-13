import React, { useEffect } from 'react'
import GuestApp from './GuestApp'
import { setReadOnly } from '../lib/supabase'

// The admin's "View as customer": the real customer app, loaded with that customer's own orders,
// payments and profile, but read-only. Writes to the database are blocked in lib/supabase.js, and
// calls to the server functions (checkout, emails, payment sync) are blocked here, so nothing the
// admin taps can order, pay, email or edit anything.
export default function CustomerPreview({ customer, onExit }) {
  // Turn read-only on before the customer app renders anything, and off again on the way out
  setReadOnly(true)
  useEffect(() => {
    const realFetch = window.fetch
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input?.url || ''
      if (url.includes('/.netlify/functions/')) {
        return Promise.resolve(new Response(JSON.stringify({ error: 'Preview only: nothing is sent or saved.' }), { status: 403, headers: { 'Content-Type': 'application/json' } }))
      }
      return realFetch(input, init)
    }
    return () => { window.fetch = realFetch; setReadOnly(false) }
  }, [])

  const name = customer.name || customer.email
  return (
    <div>
      <div style={{ position: 'sticky', top: 0, zIndex: 1000, background: '#083525', color: '#faf8f3', padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '16px', flexWrap: 'wrap', fontSize: '13px', letterSpacing: '0.02em' }}>
        <span>Viewing as <strong style={{ color: '#D4A373' }}>{name}</strong> · preview only, nothing you do here is saved</span>
        <button onClick={onExit} style={{ background: '#D4A373', color: '#083525', border: 'none', padding: '6px 14px', fontSize: '12px', fontWeight: 600, letterSpacing: '0.04em', cursor: 'pointer' }}>Exit preview</button>
      </div>
      <GuestApp key={customer.id} user={{ id: customer.id, email: customer.email }} onLogout={onExit} onAdmin={onExit} />
    </div>
  )
}
