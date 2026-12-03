import { Resend } from 'resend'
import { sendOrderEmails } from './orderEmails.js'

// Finishes a weekly order from its Stripe Checkout session: records the payment (paid, processing
// for a bank debit that has started, or unpaid when one failed) and sends the confirmation and the
// admin notice the first time the order is settled or underway. Shared by the Stripe webhook and
// payment-sync (the site asking Stripe directly when the customer comes back), so a missed webhook
// never leaves a paid order looking unpaid.
export async function settleOrderFromSession({ admin, session, status, siteUrl }) {
  const orderId = session.metadata?.order_id || session.client_reference_id
  if (!orderId) return { ignored: 'no order on the session' }
  const method = session.metadata?.pay_by === 'bank' ? 'bank' : 'card'
  const email = session.customer_email || session.customer_details?.email || session.metadata?.email || ''
  // The pretax/tax split the checkout stamped on the session (cents, as strings)
  const metaCents = (k) => { const n = Number(session.metadata?.[k]); return session.metadata?.[k] !== undefined && Number.isFinite(n) ? Math.round(n) : null }

  const { data: before } = await admin.from('order_payments').select('status').eq('order_id', orderId).maybeSingle()
  const wasUnderway = before?.status === 'paid' || before?.status === 'processing'
  // Never downgrade a paid order because a later look at the session says less
  if (before?.status === 'paid' && status !== 'paid') return { order_id: orderId, status: 'paid', method, emailed: false, unchanged: true }

  const row = {
    order_id: orderId, email, status, method,
    amount_cents: session.amount_total ?? null, pretax_cents: metaCents('pretax_cents'), tax_cents: metaCents('tax_cents'),
    food_cents: metaCents('food_cents'), delivery_cents: metaCents('delivery_cents'), due_cents: session.amount_total ?? null,
    paid_at: status === 'paid' ? new Date().toISOString() : null,
    paid_via: status === 'paid' ? 'stripe' : null,
    stripe_session_id: session.id,
    stripe_payment_intent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null,
    note: status === 'unpaid' ? 'Bank payment failed' : '',
    updated_at: new Date().toISOString()
  }
  const { error: upsertError } = await admin.from('order_payments').upsert(row, { onConflict: 'order_id' })
  if (upsertError) throw new Error(upsertError.message)

  // One confirmation per order: when it first becomes paid or processing. A later "paid" after
  // "processing" (the bank debit settling) is recorded quietly.
  let emailed = false
  if ((status === 'paid' || status === 'processing') && !wasUnderway && process.env.RESEND_API_KEY) {
    try {
      await sendOrderEmails({ supabase: admin, resend: new Resend(process.env.RESEND_API_KEY), orderId, siteUrl, payment: { method, status } })
      emailed = true
    } catch (err) { console.error('Order emails failed:', err) }
  }
  return { order_id: orderId, status, method, emailed }
}

// What a Checkout session says about the money: paid, still processing, or (for a failed bank
// debit) unpaid. `failed` is true when Stripe told us the async payment failed.
export const statusFromSession = (session, failed = false) =>
  failed ? 'unpaid' : session.payment_status === 'paid' ? 'paid' : 'processing'
