import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { settleOrderFromSession, statusFromSession } from '../lib/settleOrder.js'
import { isAdminEmail } from '../../src/lib/admins.js'

// The site asks Stripe directly whether an order's Checkout session was paid, and finishes the
// order if so. Called when a customer comes back from Stripe (and by the admin's Refresh), so a
// webhook that never arrived, or arrived with a bad signature, can't leave a paid order unpaid.
// POST { orderId } with the customer's token (their own order) or an admin's.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_KEY
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const missing = ['STRIPE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'].filter(k => !process.env[k])
  if (missing.length) return json(500, { error: `Missing ${missing.join(', ')}` })

  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return json(401, { error: 'Not signed in' })
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } })
  const { data: { user } = {}, error: authError } = await supabase.auth.getUser(token)
  if (authError || !user) return json(401, { error: 'Invalid session' })

  let payload
  try { payload = await req.json() } catch { return json(400, { error: 'Invalid JSON' }) }
  const orderId = String(payload?.orderId || '').trim()
  if (!orderId) return json(400, { error: 'orderId is required' })

  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data: pay } = await admin.from('order_payments').select('email, status, method, stripe_session_id').eq('order_id', orderId).maybeSingle()
  if (!pay) return json(404, { error: 'No payment on this order' })
  if (pay.email?.toLowerCase() !== user.email.toLowerCase() && !isAdminEmail(user.email)) return json(403, { error: 'Not your order' })
  if (pay.status === 'paid') return json(200, { order_id: orderId, status: 'paid', method: pay.method, unchanged: true })
  if (!pay.stripe_session_id) return json(200, { order_id: orderId, status: pay.status, method: pay.method, unchanged: true, reason: 'no Stripe session' })

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() })
  let session
  try { session = await stripe.checkout.sessions.retrieve(pay.stripe_session_id) } catch (err) { return json(502, { error: 'Stripe: ' + err.message }) }
  // An open session the customer walked away from changes nothing
  if (session.status !== 'complete') return json(200, { order_id: orderId, status: pay.status, method: pay.method, unchanged: true, reason: `session ${session.status}` })

  const siteUrl = process.env.URL || new URL(req.url).origin
  try {
    const result = await settleOrderFromSession({ admin, session, status: statusFromSession(session), siteUrl })
    return json(200, result)
  } catch (err) {
    console.error('payment-sync failed:', err)
    return json(500, { error: err.message })
  }
}
