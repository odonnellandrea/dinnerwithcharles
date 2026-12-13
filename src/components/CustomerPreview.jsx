import React, { useEffect } from 'react'
import GuestApp from './GuestApp'
import { setPreviewMode } from '../lib/supabase'

// The admin's two ways into the customer app as one customer. Both load that customer's own orders,
// payments and profile, with the signed-in admin's access:
//   mode 'view'  - "View as customer": read-only. Nothing is saved, paid, emailed or edited.
//   mode 'order' - "Order for customer": the order is placed by the admin-place-order server function, saved as
//                  their order but marked as placed by the admin (their discounts applied, the usual confirmation
//                  emailed to them); nothing else can change.
// Saves from the browser are blocked in lib/supabase.js. Here, calls to the server functions are held back too:
// in 'view' all of them, in 'order' only admin-place-order gets through.
export default function CustomerPreview({ customer, mode = 'view', onExit }) {
  // Set before the customer app renders anything, and cleared on the way out
  setPreviewMode(mode, customer.email)
  useEffect(() => {
    const realFetch = window.fetch
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input?.url || ''
      if (url.includes('/.netlify/functions/') && !(mode === 'order' && url.includes('/admin-place-order'))) {
        return Promise.resolve(new Response(JSON.stringify({ error: 'Preview only: nothing is sent or saved.' }), { status: 403, headers: { 'Content-Type': 'application/json' } }))
      }
      return realFetch(input, init)
    }
    return () => { window.fetch = realFetch; setPreviewMode(null) }
  }, [mode])

  const name = customer.name || customer.email
  return (
    <div>
      <div style={{ position: 'sticky', top: 0, zIndex: 1000, background: '#083525', color: '#faf8f3', padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '16px', flexWrap: 'wrap', fontSize: '13px', letterSpacing: '0.02em' }}>
        {mode === 'order'
          ? <span>Ordering for <strong style={{ color: '#D4A373' }}>{name}</strong> · the order is saved to their account and they get the usual confirmation email</span>
          : <span>Viewing as <strong style={{ color: '#D4A373' }}>{name}</strong> · preview only, nothing you do here is saved</span>}
        <button onClick={onExit} style={{ background: '#D4A373', color: '#083525', border: 'none', padding: '6px 14px', fontSize: '12px', fontWeight: 600, letterSpacing: '0.04em', cursor: 'pointer' }}>{mode === 'order' ? 'Done' : 'Exit preview'}</button>
      </div>
      <GuestApp key={`${customer.id}-${mode}`} user={{ id: customer.id, email: customer.email }} onLogout={onExit} onAdmin={onExit} />
    </div>
  )
}
