// Matching a Zelle receipt (who sent it, how much, the memo) to an order waiting on payment.
// Pure functions, so they can be tested without a database.
//
// Order of operations (who first, money last):
//   1. WHO. The sender must be the owner of an order's account: the sender line matches the customer's name
//      (or the name in their email address), or the sender is a known payer for that customer (PAYER_ALIASES).
//   2. WHICH ORDER. That customer's open orders are narrowed by a date in the memo ("12-14" is the delivery
//      date, Dec 14), then, if several are left, by the amount.
//   3. THE MONEY. Within a dollar of what the order costs, it is applied automatically and the difference is
//      reported as short or over. Further off than that, nothing is applied: the receipt waits for the admin.
// An amount alone never identifies anyone, and a memo name without a matching sender is only a suggestion.
// Nothing here changes what an order costs; a payment that doesn't equal the amount due is recorded as short or over.

// People who pay for someone else's account: the payer's name -> the customer(s) they pay for.
// Add a line when a spouse, parent or employer regularly pays for a client.
export const PAYER_ALIASES = [
  { payer: 'Eric Wald', clients: ['Jennifer Wang'] }
]

import { paymentSnapshot } from '../../src/lib/pricing.js'

const AMOUNT_TOLERANCE_CENTS = 100 // a dollar either way is applied (and flagged short or over); more waits for the admin

const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)

// Every word of the account name appears in the text (sender line or memo), in any order.
// "Jessica Fuqua" matches "JESSICA M FUQUA" and "fuqua jessica"; "Jess" alone does not match.
export const nameMatches = (accountName, text) => {
  const want = clean(accountName), have = new Set(clean(text))
  return want.length > 0 && want.every(w => have.has(w))
}
// The same name written in a different order or with a middle initial ("Jennifer Wang" = "WANG JENNIFER")
const sameName = (a, b) => nameMatches(a, b) && nameMatches(b, a)
// The sender's name is spelled in the customer's email address: "SIMING ZHU" fits simingy.zhu@gmail.com.
// Needs two words of three letters or more, all inside the part before the @, so one common word never matches.
export const emailMatches = (email, text) => {
  const local = String(email || '').split('@')[0].toLowerCase().replace(/[^a-z]/g, '')
  const words = clean(text).filter(w => w.length >= 3)
  return local.length > 0 && words.length >= 2 && words.every(w => local.includes(w))
}
// A looser check, used only to suggest an order (never to apply one): the last name alone
export const lastNameMatches = (accountName, text) => {
  const want = clean(accountName); if (!want.length) return false
  return new Set(clean(text)).has(want[want.length - 1])
}

// How the sender relates to this order's owner: 'sender name', 'payer alias', or null
export function senderIsOwner(c, sender, aliases = PAYER_ALIASES) {
  if (nameMatches(c.name, sender) || emailMatches(c.email, sender)) return 'sender name'
  const aliased = aliases.some(a => nameMatches(a.payer, sender) && nameMatches(sender, a.payer) && (a.clients || []).some(cl => sameName(cl, c.name)))
  return aliased ? 'payer alias' : null
}

// "siming - 12-14" -> { month: 12, day: 14 }; null when the memo has no date
export function memoDate(memo) {
  const m = String(memo || '').match(/(?<!\d)(\d{1,2})\s*[-/.]\s*(\d{1,2})(?!\d)/)
  if (!m) return null
  const month = Number(m[1]), day = Number(m[2])
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { month, day } : null
}
const onDate = (c, d) => { const [, mo, da] = String(c.delivery_date || '').split('-').map(Number); return mo === d.month && da === d.day }

const money = (c) => `$${(c / 100).toFixed(2)}`
const diffText = (diff) => `${diff < 0 ? 'short by' : 'over by'} ${money(Math.abs(diff))}`

// candidates: [{ order_id, name, email, expected_cents, delivery_date }] for orders awaiting Zelle or cash.
// Returns { match, reason, diff } with exactly one order to apply the payment to (diff is received minus due, in
// cents, 0 when exact), or { match: null, reason, possible: [...] } to leave it for the admin.
export function matchReceipt({ sender, memo, amount_cents }, candidates, { aliases = PAYER_ALIASES } = {}) {
  const owners = candidates.map(c => ({ c, how: senderIsOwner(c, sender, aliases) })).filter(x => x.how)

  if (!owners.length) {
    // Nobody on file is the sender. Say what the memo or the amount hints at, but apply nothing.
    const byMemo = candidates.filter(c => nameMatches(c.name, memo))
    if (byMemo.length) return { match: null, reason: `the memo names ${[...new Set(byMemo.map(c => c.name))].join(' / ')}, but the sender (${sender}) isn't on their account. Confirm by hand, or add a payer alias`, possible: byMemo }
    const byLast = candidates.filter(c => lastNameMatches(c.name, sender))
    if (byLast.length) return { match: null, reason: `only the last name fits (${[...new Set(byLast.map(c => c.name))].join(' / ')}). Confirm by hand`, possible: byLast }
    const byAmount = candidates.filter(c => Math.abs(c.expected_cents - amount_cents) <= AMOUNT_TOLERANCE_CENTS)
    if (byAmount.length) return { match: null, reason: `no account fits the sender (${sender}); the amount alone fits ${byAmount.map(c => `${c.name} (${money(c.expected_cents)})`).join(', ')}, which is not enough to apply it. Confirm by hand`, possible: [] }
    return { match: null, reason: 'no order fits', possible: [] }
  }

  // One customer: the sender's account. (A payer who pays for several people needs the memo to say which.)
  const clients = [...new Set(owners.map(x => String(x.c.email || x.c.name).toLowerCase()))]
  let pool = owners
  if (clients.length > 1) {
    const named = owners.filter(x => nameMatches(x.c.name, memo))
    const namedClients = [...new Set(named.map(x => String(x.c.email || x.c.name).toLowerCase()))]
    if (namedClients.length !== 1) return { match: null, reason: `${sender} could be paying for more than one account (${[...new Set(owners.map(x => x.c.name))].join(' / ')}). Confirm by hand`, possible: owners.map(x => x.c) }
    pool = named
  }
  const how = pool[0].how
  let orders = pool.map(x => x.c)
  const who = orders[0].name

  // The right delivery week: a date in the memo picks the order. A date that fits none of their orders applies nothing.
  const date = memoDate(memo)
  let dated = false
  if (date) {
    const onThatDay = orders.filter(c => onDate(c, date))
    if (!onThatDay.length) return { match: null, reason: `the memo says ${date.month}-${date.day}, but ${who} has no open order for that date. Confirm by hand`, possible: orders }
    orders = onThatDay; dated = true
  }
  // Still several: the amount may single one out of this customer's own orders (never across customers)
  if (orders.length > 1) {
    const fits = orders.filter(c => Math.abs(c.expected_cents - amount_cents) <= AMOUNT_TOLERANCE_CENTS)
    if (fits.length !== 1) return { match: null, reason: `${who} has ${orders.length} open orders and nothing says which one. Confirm by hand`, possible: orders }
    orders = fits
  }

  const c = orders[0], diff = amount_cents - c.expected_cents
  if (Math.abs(diff) > AMOUNT_TOLERANCE_CENTS) {
    // The right person, the wrong money: never applied, and never moved to someone else's order
    return { match: null, reason: `${who}'s order is ${money(c.expected_cents)}, but ${money(amount_cents)} arrived (${diffText(diff)})`, possible: [c] }
  }
  return { match: c, reason: `${how}${dated ? ', memo date' : ''} and amount`, diff }
}

// The order_payments row for an order a Zelle has been matched to. The order keeps its own price: the breakdown
// and due_cents are what it costs (from match.price, untouched), amount_cents is what arrived. A payment that
// isn't exact is noted as SHORT or OVER and nothing else changes: no delivery fee, tax or total is rewritten.
export function paidRowFor({ match, receipt, now = new Date() }) {
  const diff = receipt.amount_cents - match.expected_cents
  const dollars = (c) => `$${(Math.abs(c) / 100).toFixed(2)}`
  return {
    diff,
    row: {
      order_id: match.order_id, email: match.email, status: 'paid', method: 'zelle', ...paymentSnapshot(match.price),
      paid_via: 'auto', zelle_txn: receipt.transaction, amount_cents: receipt.amount_cents, paid_at: now.toISOString(),
      note: `Zelle from ${receipt.sender}${receipt.memo ? ` · memo "${receipt.memo}"` : ''} · txn ${receipt.transaction}${diff ? ` · ${diff < 0 ? 'SHORT' : 'OVER'} by ${dollars(diff)} (due ${dollars(match.expected_cents)})` : ''}`,
      updated_at: now.toISOString()
    }
  }
}

// Parses the text of a Chase "You received money with Zelle" email into the fields above.
// Tolerates the table characters Gmail adds when it flattens the HTML.
export function parseChaseZelle(text) {
  const t = String(text || '').replace(/\r/g, '').replace(/[|#*]+/g, ' ').replace(/[ \t]+/g, ' ')
  const sender = (t.match(/\n?\s*([A-Z][A-Z' .-]{1,60}?)\s+sent you money/i) || [])[1]?.trim() || ''
  const amount = (t.match(/Amount\s*\$?\s*([\d,]+\.\d{2})/i) || [])[1]
  const transaction = (t.match(/Transaction number\s*(\d{6,})/i) || [])[1] || ''
  const memoRaw = (t.match(/Memo\s*\n?\s*([^\n]*)/i) || [])[1] || ''
  const memo = /^n\/?a$/i.test(memoRaw.trim()) ? '' : memoRaw.trim()
  const sentOn = (t.match(/Sent on\s*([A-Za-z]{3,9} \d{1,2}, \d{4})/) || [])[1] || ''
  return { sender, amount_cents: amount ? Math.round(parseFloat(amount.replace(/,/g, '')) * 100) : null, transaction, memo, sent_on: sentOn }
}
