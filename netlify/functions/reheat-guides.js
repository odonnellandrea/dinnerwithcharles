import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { reheatGuideEmail } from '../emails/templates.js'

// Delivery day, noon New York time: every confirmed order being delivered today gets the
// "Happy delivery day" email with the link to its reheat guide, once. Runs at 16:00 and 17:00 UTC
// (noon in New York across daylight saving) and only acts in the run where New York's clock says 12.
// Marking an order delivered no longer sends this; the admin can still resend from the Orders tab.
//
// Netlify env: SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, URL (set by Netlify).
export const config = { schedule: '0 16,17 * * *' }

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const EMAIL_FROM = process.env.EMAIL_FROM || 'Dinner with Charles <onboarding@resend.dev>'
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || 'info@dinnerwithcharles.com'
const NY = 'America/New_York'
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// New York's date and hour right now
export const nyNow = (d = new Date()) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: NY, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(d).map(p => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
}

export default async (req) => {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.RESEND_API_KEY) return json(500, { error: 'Missing SUPABASE_SERVICE_ROLE_KEY or RESEND_API_KEY' })
  const now = nyNow()
  const force = new URL(req.url).searchParams.get('force') === '1' // for a test run by hand
  if (now.hour !== 12 && !force) return json(200, { skipped: `New York hour is ${now.hour}, not noon` })

  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const resend = new Resend(process.env.RESEND_API_KEY)
  const siteUrl = process.env.URL || 'https://dinnerwithcharles.com'

  const { data: rows, error } = await admin.from('Orders').select('*').eq('delivery_date', now.date).neq('status', 'cancelled').is('reheat_email_sent_at', null)
  if (error) return json(500, { error: error.message })
  if (!rows?.length) return json(200, { date: now.date, sent: [], skipped: 'no orders waiting' })

  // Nothing is confirmed until it's paid: an unpaid card or Zelle order isn't being delivered (unless the admin confirmed it without payment)
  const orderIds = [...new Set(rows.map(r => r.order_id))]
  const { data: payRows } = await admin.from('order_payments').select('order_id, status, method, confirmed_without_payment_at').in('order_id', orderIds)
  const unconfirmed = new Set((payRows || []).filter(p => p.status === 'unpaid' && p.method && !p.confirmed_without_payment_at).map(p => p.order_id))

  const sent = [], skipped = [], failed = []
  for (const orderId of orderIds) {
    if (unconfirmed.has(orderId)) { skipped.push(orderId); continue }
    const orderRows = rows.filter(r => r.order_id === orderId)
    // Claim first, so two overlapping runs can't email twice
    const { data: claimed } = await admin.from('Orders').update({ reheat_email_sent_at: new Date().toISOString() }).eq('order_id', orderId).is('reheat_email_sent_at', null).select('order_id')
    if (!claimed?.length) { skipped.push(orderId); continue }
    const message = reheatGuideEmail({ rows: orderRows, siteUrl })
    const { data, error: sendError } = await resend.emails.send({ from: EMAIL_FROM, replyTo: EMAIL_REPLY_TO, to: orderRows[0].email, subject: message.subject, html: message.html })
    await admin.rpc('log_email', { p_kind: 'reheat_link', p_email: orderRows[0].email, p_subject: message.subject, p_status: sendError ? 'failed' : 'sent', p_resend_id: data?.id || null, p_error: sendError ? (sendError.message || String(sendError)) : null, p_order_id: orderId, p_delivery_date: now.date }).then(() => {}, () => {})
    if (sendError) {
      // Let it be tried again by hand: undo the claim
      await admin.from('Orders').update({ reheat_email_sent_at: null }).eq('order_id', orderId)
      failed.push(orderId)
    } else sent.push(orderId)
  }
  return json(200, { date: now.date, sent, skipped, failed })
}
