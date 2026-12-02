// Matching a Zelle receipt (who sent it, how much, the memo) to an order waiting on payment.
// Pure functions, so they can be tested without a database.

const clean = (s) => String(s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)

// Every word of the account name appears in the text (sender line or memo), in any order.
// "Jessica Fuqua" matches "JESSICA M FUQUA" and "fuqua jessica"; "Jess" alone does not match.
export const nameMatches = (accountName, text) => {
  const want = clean(accountName), have = new Set(clean(text))
  return want.length > 0 && want.every(w => have.has(w))
}
// A looser check for the sender line: the last name alone (a spouse's account, or a nickname)
export const lastNameMatches = (accountName, text) => {
  const want = clean(accountName); if (!want.length) return false
  return new Set(clean(text)).has(want[want.length - 1])
}

// candidates: [{ order_id, name, expected_cents }] for orders awaiting Zelle or cash.
// Returns { match, reason } with exactly one order, or { match: null, reason, possible: [...] }.
export function matchReceipt({ sender, memo, amount_cents }, candidates) {
  const amountOk = (c) => Math.abs(c.expected_cents - amount_cents) <= 100 // a dollar either way
  const byMemo = candidates.filter(c => nameMatches(c.name, memo))
  const bySender = candidates.filter(c => nameMatches(c.name, sender))
  const byLast = candidates.filter(c => lastNameMatches(c.name, sender) || lastNameMatches(c.name, memo))
  const tiers = [
    ['memo name and amount', byMemo.filter(amountOk)],
    ['sender name and amount', bySender.filter(amountOk)],
    ['memo name', byMemo],
    ['sender name', bySender],
    ['last name and amount', byLast.filter(amountOk)],
    ['amount alone', candidates.filter(amountOk)]
  ]
  for (const [reason, list] of tiers) {
    if (list.length === 1) return { match: list[0], reason }
    if (list.length > 1 && reason !== 'amount alone') return { match: null, reason: `more than one order fits (${reason})`, possible: list }
  }
  const possible = candidates.filter(amountOk)
  return { match: null, reason: possible.length ? 'more than one order at this amount' : 'no order fits', possible }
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
