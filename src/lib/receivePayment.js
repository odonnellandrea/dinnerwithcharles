import { deliveryForReceived, paymentSnapshot } from './pricing'

// Mark paid, for the admin: asks how much actually arrived. If it's not the amount due, the usual
// reason is a different delivery fee, so the order's breakdown is adjusted (delivery fee, tax and
// total recalculated) to match what was received. Falls back to recording the amount as received
// with the difference left visible. Returns null when the admin cancels.
//   price: the priceOrder() result for this order    name: for the prompts
//   defaultCents: what to pre-fill (a Zelle receipt's amount), else the amount due
// Returns { receivedCents, deliveryOverrideCents (or null), snapshot, adjusted }
const dollars = (cents) => `$${(cents / 100).toFixed(2)}`

export function askReceived({ price, name, defaultCents }) {
  const dueCents = Math.round(price.total * 100)
  const snapshotFor = (p, receivedCents, due = dueCents) => ({ ...paymentSnapshot(p), due_cents: due, amount_cents: receivedCents })
  if (price.complimentary || dueCents <= 0) return { receivedCents: dueCents, deliveryOverrideCents: null, snapshot: snapshotFor(price, dueCents), adjusted: false }

  const answer = window.prompt(`Amount received from ${name || 'the customer'}?\nAmount due: ${dollars(dueCents)} (tax included). Change it only if they paid a different amount.`, ((defaultCents ?? dueCents) / 100).toFixed(2))
  if (answer === null) return null
  const received = Math.round(parseFloat(String(answer).replace(/[$,\s]/g, '')) * 100)
  if (!Number.isFinite(received) || received <= 0) { window.alert('Enter the amount as a number, like 172.02.'); return null }
  if (received === dueCents) return { receivedCents: received, deliveryOverrideCents: null, snapshot: snapshotFor(price, received), adjusted: false }

  const diff = received - dueCents
  const fit = deliveryForReceived(price, received)
  if (fit) {
    const was = Math.round(price.messengerFee * 100)
    const ok = window.confirm(
      `${dollars(received)} is ${dollars(Math.abs(diff))} ${diff < 0 ? 'less' : 'more'} than the ${dollars(dueCents)} due.\n\n` +
      `Adjust the delivery fee from ${dollars(was)} to ${dollars(fit.delivery_cents)}? Tax and the total are recalculated so the order's breakdown adds up to what was received` +
      `${fit.total_cents !== received ? ` (within a cent: ${dollars(fit.total_cents)})` : ''}.\n\n` +
      `OK = adjust the delivery fee.   Cancel = other options.`
    )
    if (ok) {
      const adjusted = { ...price, messengerFee: fit.delivery_cents / 100 }
      // Reprice the exact numbers the order will show from now on
      const food = price.subtotal - price.discount
      const tax = Math.round((Math.round(food * 100) + fit.delivery_cents) * (price.taxRate || 0)) / 100
      adjusted.tax = tax
      adjusted.total = Math.round((Math.round(food * 100) + fit.delivery_cents + Math.round(tax * 100))) / 100
      return { receivedCents: fit.total_cents, deliveryOverrideCents: fit.delivery_cents, snapshot: snapshotFor(adjusted, fit.total_cents, Math.round(adjusted.total * 100)), adjusted: true }
    }
  }
  const keep = window.confirm(
    `Record ${dollars(received)} as received and leave the order's breakdown as it is?\n\n` +
    `The ${dollars(Math.abs(diff))} ${diff < 0 ? 'shortfall' : 'overpayment'} will show in the payments CSV as a difference.\n\nOK = record it.   Cancel = don't mark paid.`
  )
  if (!keep) return null
  return { receivedCents: received, deliveryOverrideCents: null, snapshot: snapshotFor(price, received), adjusted: false }
}
