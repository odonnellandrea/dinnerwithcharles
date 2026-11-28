import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { giftRequestEmail, giftReceivedEmail } from '../emails/templates.js'

// POST { id } from the gift page right after a request is saved. Emails the admin the details and
// the buyer a warm confirmation. Needs no sign-in: the claim_gift_notice database function only
// releases a request made in the last 15 minutes, once, so a guessed id gets nothing.
// Netlify env vars: RESEND_API_KEY, EMAIL_FROM, EMAIL_REPLY_TO, ADMIN_NOTIFY_EMAIL (default info@dinnerwithcharles.com).
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_KEY
const EMAIL_FROM = process.env.EMAIL_FROM || 'Dinner with Charles <onboarding@resend.dev>'
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || 'info@dinnerwithcharles.com'
const NOTIFY_TO = process.env.ADMIN_NOTIFY_EMAIL || 'info@dinnerwithcharles.com'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  if (!process.env.RESEND_API_KEY) return json(500, { error: 'RESEND_API_KEY is not set' })
  let payload
  try { payload = await req.json() } catch { return json(400, { error: 'Invalid JSON' }) }
  const id = payload?.id
  if (!UUID.test(id || '')) return json(400, { error: 'id is required' })

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } })
  const { data: request, error } = await supabase.rpc('claim_gift_notice', { gid: id })
  if (error) {
    if (/claim_gift_notice|gift_requests/.test(error.message || '')) return json(500, { error: 'Run supabase/migrations/20261128_gift_requests.sql first' })
    return json(500, { error: error.message })
  }
  if (!request) return json(200, { skipped: 'nothing to send' })

  const siteUrl = process.env.URL || new URL(req.url).origin
  const resend = new Resend(process.env.RESEND_API_KEY)
  const admin = giftRequestEmail({ request, siteUrl })
  const buyer = giftReceivedEmail({ request, siteUrl })
  const [a, b] = await Promise.all([
    resend.emails.send({ from: EMAIL_FROM, to: NOTIFY_TO, replyTo: request.buyer_email, subject: admin.subject, html: admin.html }),
    resend.emails.send({ from: EMAIL_FROM, to: request.buyer_email, replyTo: EMAIL_REPLY_TO, subject: buyer.subject, html: buyer.html })
  ])
  if (a.error) console.error('Gift admin email failed:', a.error)
  if (b.error) console.error('Gift buyer email failed:', b.error)
  if (a.error && b.error) return json(502, { error: a.error.message })
  return json(200, { admin: a.data?.id || null, buyer: b.data?.id || null })
}
