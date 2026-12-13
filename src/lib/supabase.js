import { createClient } from '@supabase/supabase-js'

// The one Supabase connection for the whole app. Every screen imports this rather than making
// its own: each client runs its own sign-in handling over the same saved login, and with many
// of them the refreshes and locks collide, which stalls sign-in and makes loads come back empty.
const client = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_KEY
)

// While the admin is looking at the customer app as one customer, writes are held back:
//   'view'  (View as customer): nothing is saved. Every insert, update, upsert, delete and rpc quietly does
//           nothing and reports "Preview only", so a tap can never order, pay or edit for them.
//   'order' (Order for customer): the order itself can be saved (Orders insert) and its discounts applied
//           for that customer; everything else stays blocked.
// In both, the discount lookups ask about the customer, not the signed-in admin.
let mode = null, asEmail = ''
export const setPreviewMode = (m, email = '') => { mode = m || null; asEmail = String(email || '').toLowerCase() }
export const previewMode = () => mode

const WRITES = new Set(['insert', 'update', 'upsert', 'delete'])
const BLOCKED = { data: null, error: { message: 'Preview only: nothing is saved.' }, count: null, status: 0, statusText: 'Preview only' }

// Any chain of calls (.insert(...).select().single() and so on) that resolves to the blocked result
const blockedChain = () => {
  const chain = new Proxy(function () {}, {
    get: (_, prop) => prop === 'then' ? (ok, fail) => Promise.resolve(BLOCKED).then(ok, fail) : () => chain,
    apply: () => chain
  })
  return chain
}

export const supabase = new Proxy(client, {
  get(target, prop) {
    if (prop === 'from') {
      return (table) => new Proxy(target.from(table), {
        get(query, p) {
          if (mode && WRITES.has(p) && !(mode === 'order' && table === 'Orders' && p === 'insert')) return blockedChain
          const v = query[p]
          return typeof v === 'function' ? v.bind(query) : v
        }
      })
    }
    if (prop === 'rpc') {
      return (name, args) => {
        if (!mode) return target.rpc(name, args)
        if (name === 'my_pending_discount') return target.rpc('admin_pending_discount', { addr: asEmail })
        if (name === 'redeem_discounts' && mode === 'order') return target.rpc('admin_redeem_discounts', args)
        return blockedChain()()
      }
    }
    const v = target[prop]
    return typeof v === 'function' ? v.bind(target) : v
  }
})
