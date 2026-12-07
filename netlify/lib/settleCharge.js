// Marks a delivery/Uber charge paid from its Stripe Checkout session. Shared by the Stripe webhook and
// the charge function's "check payment" (so a missed webhook never leaves a paid charge looking unpaid).
// Never downgrades a charge that is already paid.
export async function settleChargeFromSession({ admin, session }) {
  const chargeId = session.metadata?.charge_id
  if (!chargeId) return { ignored: 'no charge on the session' }
  const { data: before, error: readError } = await admin.from('order_charges').select('status').eq('id', chargeId).maybeSingle()
  if (readError) throw new Error(readError.message)
  if (!before) return { charge_id: chargeId, ignored: 'no such charge' }
  if (before.status === 'paid') return { charge_id: chargeId, status: 'paid', unchanged: true }
  if (session.payment_status !== 'paid') return { charge_id: chargeId, status: before.status, unchanged: true }
  const { error } = await admin.from('order_charges').update({
    status: 'paid', method: 'card', paid_via: 'stripe', paid_at: new Date().toISOString(),
    total_cents: session.amount_total ?? null,
    stripe_session_id: session.id,
    stripe_payment_intent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null
  }).eq('id', chargeId)
  if (error) throw new Error(error.message)
  return { charge_id: chargeId, status: 'paid' }
}
