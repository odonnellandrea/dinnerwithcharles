import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { paymentReminderEmail, paymentDueEmail } from '../emails/templates.js'
import { priceStoredOrder } from '../lib/orderPrice.js'
import { paymentDueStage } from '../lib/paymentDue.js'

// Runs every hour (Netlify scheduled function). Any order whose card checkout was started more than
// an hour ago and never finished gets one email: it's saved, not confirmed, here's the link to pay.
// The order_payments note remembers that the reminder went out, so nobody is emailed twice.
//
// Netlify env: SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, URL (set by Netlify).
export const config = { schedule: '@hourly' }

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const EMAIL_FROM = process.env.EMAIL_FROM || 'Dinner with Charles <onboarding@resend.dev>'
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || 'info@dinnerwithcharles.com'
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export default async (req) => {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.RESEND_API_KEY) return json(500, { error: 'Missing SUPABASE_SERVICE_ROLE_KEY or RESEND_API_KEY' })
  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const resend = new Resend(process.env.RESEND_API_KEY)
  const siteUrl = process.env.URL || 'https://dinnerwithcharles.com'
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const today = new Date().toISOString().slice(0, 10)

  const { data: pending, error } = await admin.from('order_payments')
    .select('order_id, email, amount_cents, note, updated_at, method')
    .eq('status', 'unpaid').is('confirmed_without_payment_at', null).or('method.is.null,method.in.(card,bank,zelle,cash)').lt('updated_at', hourAgo)
  if (error) return json(500, { error: error.message })

  const sent = [], skipped = []
  for (const p of pending || []) {
    if ((p.note || '').includes('reminded')) { skipped.push(p.order_id); continue }
    const { data: rows } = await admin.from('Orders').select('*').eq('order_id', p.order_id)
    const live = (rows || []).filter(r => r.status !== 'cancelled')
    if (!live.length || live[0].delivery_date < today) { skipped.push(p.order_id); continue }
    // An order saved without a price on its payment row (the customer never got as far as choosing) is priced now
    let total = (p.amount_cents || 0) / 100
    if (!p.amount_cents) { const priced = await priceStoredOrder(admin, p.order_id, p); if (priced?.complimentary || priced?.total <= 0) { skipped.push(p.order_id); continue } total = priced?.total || 0 }
    const message = paymentReminderEmail({ rows: live, siteUrl, total, method: p.method || 'zelle', instructions: process.env.PAYMENT_INSTRUCTIONS || '' })
    const { data, error: sendError } = await resend.emails.send({ from: EMAIL_FROM, replyTo: EMAIL_REPLY_TO, to: live[0].email, subject: message.subject, html: message.html })
    await admin.rpc('log_email', { p_kind: 'payment_reminder', p_email: live[0].email, p_subject: message.subject, p_status: sendError ? 'failed' : 'sent', p_resend_id: data?.id || null, p_error: sendError ? (sendError.message || String(sendError)) : null, p_order_id: p.order_id, p_delivery_date: live[0].delivery_date }).then(() => {}, () => {})
    if (!sendError) {
      await admin.from('order_payments').update({ note: [p.note, `reminded ${new Date().toISOString().slice(0, 16)}`].filter(Boolean).join(' · ') }).eq('order_id', p.order_id)
      sent.push(p.order_id)
    }
  }

  // Orders the admin confirmed before payment: a reminder the day after confirming, and one on the morning of
  // delivery (8am New York or later). After delivery the admin collects from "Collect payment" on This Week.
  const { data: due, error: dueError } = await admin.from('order_payments')
    .select('order_id, email, amount_cents, method, confirmed_without_payment_at, reminder_count')
    .eq('status', 'unpaid').not('confirmed_without_payment_at', 'is', null)
  if (dueError) console.error('payment-due lookup failed:', dueError)
  const dueSent = []
  for (const p of due || []) {
    const { data: rows } = await admin.from('Orders').select('*').eq('order_id', p.order_id)
    const live = (rows || []).filter(r => r.status !== 'cancelled')
    if (!live.length) continue
    const stage = paymentDueStage({ deliveryDate: live[0].delivery_date, confirmedAt: p.confirmed_without_payment_at, reminderCount: p.reminder_count || 0 })
    if (!stage) continue
    let total = (p.amount_cents || 0) / 100
    if (!p.amount_cents) { const priced = await priceStoredOrder(admin, p.order_id, p); if (priced?.complimentary || !priced?.total) continue; total = priced.total }
    const message = paymentDueEmail({ rows: live, siteUrl, total, stage, instructions: process.env.PAYMENT_INSTRUCTIONS || '' })
    const { data, error: sendError } = await resend.emails.send({ from: EMAIL_FROM, replyTo: EMAIL_REPLY_TO, to: live[0].email, subject: message.subject, html: message.html })
    await admin.rpc('log_email', { p_kind: 'payment_due', p_email: live[0].email, p_subject: message.subject, p_status: sendError ? 'failed' : 'sent', p_resend_id: data?.id || null, p_error: sendError ? (sendError.message || String(sendError)) : null, p_order_id: p.order_id, p_delivery_date: live[0].delivery_date }).then(() => {}, () => {})
    if (!sendError) {
      await admin.from('order_payments').update({ reminder_count: stage === 'today' ? 2 : 1, last_reminded_at: new Date().toISOString() }).eq('order_id', p.order_id)
      dueSent.push({ order_id: p.order_id, stage })
    }
  }
  return json(200, { sent, skipped, dueSent })
}
