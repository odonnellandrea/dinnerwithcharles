import { createClient } from '@supabase/supabase-js'

// The one Supabase connection for the whole app. Every screen imports this rather than making
// its own: each client runs its own sign-in handling over the same saved login, and with many
// of them the refreshes and locks collide, which stalls sign-in and makes loads come back empty.
const client = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_KEY
)

// Preview mode: the admin looking at the app as a customer sees their real data but can't change
// any of it. While it's on, every write (insert, update, upsert, delete, and any rpc that isn't
// a pure read) quietly does nothing and reports "Preview only", so a tap on a button can never
// order, pay, or edit on a customer's behalf.
let readOnly = false
export const setReadOnly = (on) => { readOnly = !!on }
export const isReadOnly = () => readOnly

// (my_pending_discount reads the signed-in user's own discount, which would be the admin's, so it is blocked too)
const READ_ONLY_RPCS = new Set([])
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
          if (readOnly && WRITES.has(p)) return blockedChain
          const v = query[p]
          return typeof v === 'function' ? v.bind(query) : v
        }
      })
    }
    if (prop === 'rpc') return (name, ...args) => readOnly && !READ_ONLY_RPCS.has(name) ? blockedChain()() : target.rpc(name, ...args)
    const v = target[prop]
    return typeof v === 'function' ? v.bind(target) : v
  }
})
