import React, { useState } from 'react'

// Sections you can fold up. `heading(key, label)` is a tappable title (▾ open, ▸ folded); put the
// section's body in <div hidden={!!closed[key]}> (it stays mounted, so typed text and settings are
// kept). Which sections are folded is remembered in this browser under storageKey.
export function useFolds(storageKey) {
  const [closed, setClosed] = useState(() => { try { return JSON.parse(localStorage.getItem(storageKey) || '{}') } catch { return {} } })
  const toggle = (key) => setClosed(prev => {
    const next = { ...prev, [key]: !prev[key] }
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* private window */ }
    return next
  })
  const heading = (key, label, { color = 'var(--a-green)', margin = '0 0 12px 0', size = '16px' } = {}) => (
    <h3 style={{ margin: closed[key] ? 0 : margin, fontSize: size }}>
      <button onClick={() => toggle(key)} aria-expanded={!closed[key]} style={{ background: 'none', border: 'none', padding: 0, margin: 0, cursor: 'pointer', font: 'inherit', color, textAlign: 'left', display: 'inline-flex', gap: '8px', alignItems: 'baseline' }}>
        <span aria-hidden="true" style={{ fontSize: '12px', width: '12px' }}>{closed[key] ? '▸' : '▾'}</span>{label}
      </button>
    </h3>
  )
  return { closed, toggle, heading }
}
