// Run with: npm test   (Node's built-in test runner, no extra packages)
import test from 'node:test'
import assert from 'node:assert/strict'
import { matchReceipt, memoDate, paidRowFor, emailMatches } from '../netlify/lib/zelleMatch.js'
import { priceOrder } from '../src/lib/pricing.js'

// The orders waiting on Zelle for Dec 14, as they stood when Siming's payment arrived (Dec 9)
const siming = { order_id: 'simingy.zhu@gmail.com-1796842232057', name: 'Siming Zhu', email: 'simingy.zhu@gmail.com', delivery_date: '2026-12-14', expected_cents: 17264 }
const meghana = { order_id: 'kapadia.meghana@gmail.com-1796829226373', name: 'Meghana Kapadia', email: 'kapadia.meghana@gmail.com', delivery_date: '2026-12-14', expected_cents: 16658 }
const sent = { sender: 'SIMING ZHU', amount_cents: 16664, memo: 'siming - 12-14', transaction: '31950682383' }

test("Siming's $166.64 is never attached to Meghana's $166.58 order, even though the amount fits it", () => {
  const out = matchReceipt(sent, [meghana, siming])
  assert.equal(out.match, null, 'nothing is applied automatically')
  assert.deepEqual(out.possible.map(c => c.order_id), [siming.order_id], "the only suggestion is Siming's own order")
  assert.match(out.reason, /Siming Zhu's order is \$172\.64, but \$166\.64 arrived \(short by \$6\.00\)/)
})

test('the order of the candidates does not change the answer', () => {
  assert.equal(matchReceipt(sent, [siming, meghana]).match, null)
})

test("an amount alone is never applied: with Siming's order missing, the receipt waits and suggests nobody", () => {
  const out = matchReceipt(sent, [meghana])
  assert.equal(out.match, null)
  assert.deepEqual(out.possible, [], 'no preselected suggestion for the admin to click through by accident')
  assert.match(out.reason, /amount alone/)
})

test('the sender matches and the amount is within a dollar: applied to the sender, flagged over, and the memo date picks the week', () => {
  const dec21 = { ...siming, order_id: 'siming-dec21', delivery_date: '2026-12-21', expected_cents: 16664 }
  const dec14 = { ...siming, expected_cents: 16658 }
  const out = matchReceipt(sent, [meghana, dec21, dec14])
  assert.equal(out.match.order_id, dec14.order_id, 'memo 12-14 chooses the Dec 14 order, not Dec 21 and not Meghana')
  assert.equal(out.diff, 6, 'six cents over is reported')
  assert.match(out.reason, /sender name, memo date and amount/)
})

test('a memo date that fits none of the sender\'s orders applies nothing', () => {
  const out = matchReceipt({ ...sent, memo: 'siming - 12-28' }, [{ ...siming, expected_cents: 16664 }, meghana])
  assert.equal(out.match, null)
  assert.match(out.reason, /12-28/)
})

test("a memo that names a client is only a suggestion when the sender isn't on that client's account", () => {
  const out = matchReceipt({ sender: 'SOMEONE ELSE', amount_cents: 16658, memo: 'for Meghana Kapadia' }, [meghana, siming])
  assert.equal(out.match, null)
  assert.deepEqual(out.possible.map(c => c.order_id), [meghana.order_id])
})

test('a last name alone (a spouse) is a suggestion, never applied', () => {
  const out = matchReceipt({ sender: 'RAJ KAPADIA', amount_cents: 16658, memo: '' }, [meghana, siming])
  assert.equal(out.match, null)
  assert.deepEqual(out.possible.map(c => c.order_id), [meghana.order_id])
})

test('a known payer alias is applied: Eric Wald paying for Jennifer Wang', () => {
  const jennifer = { order_id: 'jsamanthaw-1', name: 'Jennifer Wang', email: 'jsamanthaw@gmail.com', delivery_date: '2026-12-14', expected_cents: 16658 }
  const out = matchReceipt({ sender: 'ERIC WALD', amount_cents: 16658, memo: '' }, [meghana, jennifer])
  assert.equal(out.match.order_id, jennifer.order_id)
  assert.match(out.reason, /payer alias/)
  // ...but the same payer is not an alias for anyone else, even when the amount fits
  const other = matchReceipt({ sender: 'ERIC WALD', amount_cents: 16658, memo: '' }, [meghana])
  assert.equal(other.match, null)
})

test("the sender's name can be spelled in the account's email address", () => {
  assert.ok(emailMatches('simingy.zhu@gmail.com', 'SIMING ZHU'))
  assert.ok(!emailMatches('simingy.zhu@gmail.com', 'ZHU'), 'one word is not enough')
  assert.ok(!emailMatches('kapadia.meghana@gmail.com', 'SIMING ZHU'))
})

test('memo dates', () => {
  assert.deepEqual(memoDate('siming - 12-14'), { month: 12, day: 14 })
  assert.deepEqual(memoDate('dinner 12/14'), { month: 12, day: 14 })
  assert.equal(memoDate('txn 31950682383'), null)
  assert.equal(memoDate('13-45'), null)
})

test("recording the payment never rewrites the order: Meghana's order keeps its own price and delivery fee", () => {
  // Meghana's Dec 14 order priced the way the webhook prices it (Zelle: 3 entrées, 2 sides, $7 off)
  const price = priceOrder({ entreeCount: 3, saladCount: 2, discount: 7, basePrice: 160, payBy: 'zelle', deliveryDate: '2026-12-14' })
  assert.equal(Math.round(price.total * 100), 16658)
  const { row, diff } = paidRowFor({ match: { ...meghana, price }, receipt: { ...sent, amount_cents: 16664 } })
  assert.equal(diff, 6)
  assert.equal(row.amount_cents, 16664, 'what arrived')
  assert.equal(row.due_cents, 16658, 'what the order costs is untouched')
  assert.equal(row.delivery_cents, 0)
  assert.equal(row.food_cents, 15300)
  assert.equal(row.tax_cents, 1358)
  assert.equal('delivery_override_cents' in row, false, 'no per-order delivery fee is written to make the payment fit')
  assert.match(row.note, /OVER by \$0\.06 \(due \$166\.58\)/)
})

test('an exact payment has no short/over note', () => {
  const price = priceOrder({ entreeCount: 3, saladCount: 2, discount: 7, basePrice: 160, payBy: 'zelle', deliveryDate: '2026-12-14' })
  const { row, diff } = paidRowFor({ match: { ...meghana, price }, receipt: { ...sent, amount_cents: 16658 } })
  assert.equal(diff, 0)
  assert.doesNotMatch(row.note, /SHORT|OVER/)
})
