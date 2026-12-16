import test from 'node:test'
import assert from 'node:assert/strict'
import { priceOrder, holidayPackageApplies, HOLIDAY_PACKAGE_DATES } from '../src/lib/pricing.js'

const HOLIDAY = HOLIDAY_PACKAGE_DATES[0]
const price = (over = {}) => priceOrder({ entreeCount: 2, saladCount: 2, deliveryDate: HOLIDAY, ...over })

test('holiday week: 2 entrees + 2 sides is $40 off the package', () => {
  assert.equal(price({ payBy: 'card' }).subtotal, 125)       // $165 card price - $40
  assert.equal(price({ payBy: 'zelle' }).subtotal, 120)      // $160 - $40
  assert.equal(price({ payBy: 'zelle' }).holidayOff, 40)
  assert.equal(price({ payBy: 'zelle' }).total, 130.65)      // $120 + 8.875% tax
})

test('holiday week: any other combination is the regular price', () => {
  assert.equal(priceOrder({ entreeCount: 3, saladCount: 2, deliveryDate: HOLIDAY, payBy: 'zelle' }).subtotal, 160)
  assert.equal(priceOrder({ entreeCount: 2, saladCount: 3, deliveryDate: HOLIDAY, payBy: 'zelle' }).subtotal, 175)
  assert.equal(priceOrder({ entreeCount: 1, saladCount: 2, deliveryDate: HOLIDAY, payBy: 'zelle' }).subtotal, 160)
  assert.equal(priceOrder({ entreeCount: 3, saladCount: 2, deliveryDate: HOLIDAY, payBy: 'zelle' }).holidayOff, 0)
})

test('an ordinary week: 2 + 2 is not discounted', () => {
  assert.equal(priceOrder({ entreeCount: 2, saladCount: 2, deliveryDate: '2026-12-14', payBy: 'zelle' }).subtotal, 160)
  assert.equal(holidayPackageApplies('2026-12-14', 2, 2), false)
  assert.equal(holidayPackageApplies('2026-12-28', 2, 2), true)
  assert.equal(holidayPackageApplies(null, 2, 2), false)
})

test('add-ons and a courier fee still work on top, but no code or credit comes off the holiday package', () => {
  const p = price({ payBy: 'zelle', addOnsCost: 10, discount: 7, messengerFee: 5.5 })
  assert.equal(p.subtotal, 130)
  assert.equal(p.discount, 0)
  assert.equal(p.total, Math.round((130 + 5.5) * 1.08875 * 100) / 100)
})

test('a regular holiday-week order (not 2 + 2) still takes its code', () => {
  const p = priceOrder({ entreeCount: 3, saladCount: 2, deliveryDate: HOLIDAY, payBy: 'zelle', discount: 7 })
  assert.equal(p.discount, 7)
})

test('complimentary customers are not affected', () => {
  assert.equal(price({ complimentary: true }).total, 0)
  assert.equal(price({ complimentary: true }).holidayOff, 0)
})
