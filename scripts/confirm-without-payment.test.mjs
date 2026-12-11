// Run with: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { paymentDueStage } from '../netlify/lib/paymentDue.js'
import { orderConfirmationEmail, paymentDueEmail } from '../netlify/emails/templates.js'
import { reheatGuideOpen } from '../src/lib/deliveryDate.js'

// New York is UTC-5 in December: 8am there is 13:00Z.
const confirmedAt = '2026-12-10T15:00:00Z'
const stage = (iso, extra = {}) => paymentDueStage({ deliveryDate: '2026-12-14', confirmedAt, now: new Date(iso), ...extra })

test('the first reminder comes a day after confirming, not before, and only once', () => {
  assert.equal(stage('2026-12-11T14:59:00Z'), null, 'under 24 hours')
  assert.equal(stage('2026-12-11T15:00:00Z'), 'soon')
  assert.equal(stage('2026-12-11T15:00:00Z', { reminderCount: 1 }), null, 'already sent')
})

test('the delivery-morning reminder waits for 8am New York, and is sent once', () => {
  assert.equal(stage('2026-12-14T12:00:00Z'), null, '7am')
  assert.equal(stage('2026-12-14T13:00:00Z'), 'today', '8am')
  assert.equal(stage('2026-12-14T13:00:00Z', { reminderCount: 1 }), 'today', 'even after the first reminder')
  assert.equal(stage('2026-12-14T15:00:00Z', { reminderCount: 2 }), null, 'already sent')
})

test('no reminder once delivery has passed (the admin collects from This Week)', () => {
  assert.equal(stage('2026-12-15T15:00:00Z'), null)
})

test('an order confirmed on delivery morning gets the delivery-day reminder, not the day-after one', () => {
  assert.equal(paymentDueStage({ deliveryDate: '2026-12-14', confirmedAt: '2026-12-14T12:30:00Z', now: new Date('2026-12-14T13:30:00Z') }), 'today')
})

const rows = [{ order_id: 'a@b.com-1', customer_name: 'Meghana Kapadia', email: 'a@b.com', delivery_date: '2026-12-14', item_type: 'entree', item_name: 'Salmon', quantity: 3, delivery_time_slot: '[]' }]

test('a confirmed-before-payment order reads as confirmed, with the payment due', () => {
  const unpaid = orderConfirmationEmail({ rows, siteUrl: 'https://x.test', payment: { method: 'zelle', status: 'unpaid' } })
  assert.match(unpaid.subject, /one step left to confirm it/, 'an ordinary unpaid order is not confirmed')
  const confirmed = orderConfirmationEmail({ rows, siteUrl: 'https://x.test', payment: { method: 'zelle', status: 'unpaid', confirmed: true } })
  assert.equal(confirmed.subject, 'Your Dinner with Charles order for Monday, December 14')
  assert.match(confirmed.html, /Order confirmed/)
  assert.match(confirmed.html, /Your order is confirmed\. Payment of/)
  assert.doesNotMatch(confirmed.html, /one step left/)
})

test('payment-due emails: pay link, and different wording the morning of delivery', () => {
  const soon = paymentDueEmail({ rows, siteUrl: 'https://x.test', total: 166.58, stage: 'soon' })
  const today = paymentDueEmail({ rows, siteUrl: 'https://x.test', total: 166.58, stage: 'today' })
  assert.match(soon.subject, /Payment due for your Monday, December 14 order/)
  assert.equal(today.subject, "Payment due for today's delivery")
  for (const m of [soon, today]) {
    assert.match(m.html, /\$166\.58/)
    assert.match(m.html, /https:\/\/x\.test\/\?pay=a%40b\.com-1/)
  }
})

test('the reheat guide opens on delivery day for an order confirmed without payment', () => {
  const order = { delivery_date: '2026-12-14', status: 'pending' }
  const noon = new Date('2026-12-14T17:00:00Z')
  assert.equal(reheatGuideOpen(order, { status: 'unpaid', method: 'zelle' }, noon), false, 'unconfirmed and unpaid')
  assert.equal(reheatGuideOpen(order, { status: 'unpaid', method: 'zelle', confirmed_without_payment_at: '2026-12-10T15:00:00Z' }, noon), true)
})
