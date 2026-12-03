import { orderConfirmationEmail, orderNoticeEmail } from '../emails/templates.js'
import { deliveryFeeFor, pricingFor } from '../../src/lib/pricing.js'

// Sends the customer's order confirmation and the admin's new-order notice for one order, and
// writes both to email_log. Used by the Stripe webhook (with the service-role client) once a card
// or bank payment is in. Best effort on the notice and the log: the confirmation is what matters.
const EMAIL_FROM = process.env.EMAIL_FROM || 'Dinner with Charles <onboarding@resend.dev>'
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || 'info@dinnerwithcharles.com'
const ADMIN_NOTIFY_EMAIL = process.env.ADMIN_NOTIFY_EMAIL || 'info@dinnerwithcharles.com'

export async function sendOrderEmails({ supabase, resend, orderId, siteUrl, payment }) {
  const { data: rows, error } = await supabase.from('Orders').select('*').eq('order_id', orderId)
  if (error) throw new Error(error.message)
  if (!rows?.length) throw new Error('Order not found')
  const customerEmail = rows[0].email
  const { data: profile } = await supabase.from('users').select('*').ilike('email', customerEmail).maybeSingle()
  const { data: discounts } = await supabase.from('order_discounts').select('amount_cents, code').eq('order_id', orderId)
  const discount = (discounts || []).reduce((n, d) => n + Number(d.amount_cents || 0), 0) / 100
  const discountCodes = [...new Set((discounts || []).map(d => d.code).filter(Boolean))]
  const { data: payRow } = await supabase.from('order_payments').select('delivery_override_cents').eq('order_id', orderId).maybeSingle()
  const messengerFee = deliveryFeeFor(profile, payRow)
  const { basePrice, complimentary } = pricingFor(profile)

  const log = async ({ kind, to, subject, id, error: err }) => {
    try {
      await supabase.rpc('log_email', { p_kind: kind, p_email: to, p_subject: subject || '', p_status: err ? 'failed' : 'sent', p_resend_id: id || null, p_error: err ? (err.message || String(err)) : null, p_order_id: orderId, p_delivery_date: rows[0].delivery_date || null })
    } catch (e) { console.error('email_log:', e) }
  }

  const message = orderConfirmationEmail({ rows, siteUrl, messengerFee, discount, basePrice, complimentary, payment })
  const { data: sent, error: sendError } = await resend.emails.send({ from: EMAIL_FROM, replyTo: EMAIL_REPLY_TO, to: customerEmail, subject: message.subject, html: message.html })
  await log({ kind: 'order_confirmation', to: customerEmail, subject: message.subject, id: sent?.id, error: sendError })

  try {
    const { data: firstTime, error: claimError } = await supabase.rpc('claim_order_notice', { oid: orderId })
    if (claimError || firstTime === true) {
      const notice = orderNoticeEmail({ rows, profile: profile || {}, messengerFee, discount, discountCodes, basePrice, complimentary, siteUrl })
      const { data: noticeSent, error: noticeError } = await resend.emails.send({ from: EMAIL_FROM, replyTo: customerEmail, to: ADMIN_NOTIFY_EMAIL, subject: notice.subject, html: notice.html })
      await log({ kind: 'order_notice', to: ADMIN_NOTIFY_EMAIL, subject: notice.subject, id: noticeSent?.id, error: noticeError })
    }
  } catch (err) { console.error('Admin order notice failed:', err) }

  if (sendError) throw new Error(sendError.message || 'Resend refused the confirmation')
  return { id: sent?.id }
}
