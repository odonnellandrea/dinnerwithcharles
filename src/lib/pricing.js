// Shared by the order form and the confirmation email so totals never drift apart.
export const BASE_PRICE = 160
export const BASE_ENTREES = 3
export const BASE_SALADS = 2
export const EXTRA_ENTREE_PRICE = 40
export const EXTRA_SALAD_PRICE = 15
// Uber messenger for customers outside the walking range, passed through at cost.
// Default per customer; admin sets the real cost on each customer's card.
export const MESSENGER_FEE = 12
export const MESSENGER_FEE_RANGE = '$12–18'
// Paying by card costs this much more on the base package (New York asks that the card price be the
// one shown publicly, so the site quotes CARD_PRICE and offers bank, Zelle or cash at the base price).
export const CARD_SURCHARGE = 5
export const CARD_PRICE = BASE_PRICE + CARD_SURCHARGE
// How an order is paid. Card and bank go through Stripe; zelle and cash are confirmed by hand.
export const PAY_METHODS = ['card', 'bank', 'zelle', 'cash']
export const payLabel = (m) => ({ card: 'Card', bank: 'Bank transfer', zelle: 'Zelle', cash: 'Cash' }[m] || 'Zelle or cash')
export const cardSurchargeFor = (payBy) => payBy === 'card' ? CARD_SURCHARGE : 0
// New York sales tax (NYC rate), added on top of food and delivery for orders delivered from this
// date on (first taxed delivery: Monday, December 7, 2026; existing customers' $7 loyalty codes
// split the difference with them through June 2027). The same maths runs on the review screen, the email, the admin and Stripe Checkout, so
// card and Zelle customers see the same tax line.
export const TAX_RATE = 0.08875
export const TAX_STARTS = '2026-12-07'
export const TAX_LABEL = 'NY sales tax (8.875%)'
export const taxRateFor = (deliveryDate) => deliveryDate && String(deliveryDate).slice(0, 10) >= TAX_STARTS ? TAX_RATE : 0
const cents = (n) => Math.round(n * 100) / 100

// Holiday weeks: an order of exactly 2 entrées + 2 sides takes $40 off the package. Only for the delivery
// dates listed here (add a Monday to turn it on for that week, remove it to turn it off). The same rule runs
// on the order screen, the emails, the admin, the Zelle match and Stripe Checkout, because every one of them
// prices through priceOrder() with the delivery date.
export const HOLIDAY_PACKAGE_DATES = ['2026-12-21', '2026-12-28']
export const HOLIDAY_PACKAGE_OFF = 40
export const HOLIDAY_ENTREES = 2
export const HOLIDAY_SALADS = 2
export const isHolidayWeek = (deliveryDate) => !!deliveryDate && HOLIDAY_PACKAGE_DATES.includes(String(deliveryDate).slice(0, 10))
export const holidayPackageApplies = (deliveryDate, entreeCount, saladCount) =>
  isHolidayWeek(deliveryDate) && Number(entreeCount) === HOLIDAY_ENTREES && Number(saladCount) === HOLIDAY_SALADS

// What messenger delivery adds to one customer's order. Zero is a real fee (waived), so only a
// missing or invalid value falls back to the default.
export function messengerFeeFor(profile) {
  if (profile?.messenger_delivery !== true) return 0
  const fee = profile.messenger_fee == null ? NaN : Number(profile.messenger_fee)
  return Number.isFinite(fee) && fee >= 0 ? fee : MESSENGER_FEE
}

// The base package price and complimentary flag from a customer's profile (admin sets both)
export function pricingFor(profile) {
  const base = profile?.base_price == null ? NaN : Number(profile.base_price)
  return { basePrice: Number.isFinite(base) && base >= 0 ? base : BASE_PRICE, complimentary: profile?.complimentary === true }
}

// discount (dollars) comes off the food only, never the messenger fee, and never below zero.
// A complimentary order costs nothing at all.
// The two numbers the accountant needs from any payment: what was charged before tax, and the tax.
// Works on priceOrder() and giftTotal() results alike (both have total and tax).
export const taxSplitCents = (price) => ({
  pretax_cents: Math.round((Number(price.total) - Number(price.tax || 0)) * 100),
  tax_cents: Math.round(Number(price.tax || 0) * 100)
})

// Stripe's standard card fee: 2.9% + 30 cents of whatever is charged.
export const STRIPE_FEE_RATE = 0.029
export const STRIPE_FEE_FIXED_CENTS = 30
export const stripeFeeCents = (chargedCents) => Math.round(chargedCents * STRIPE_FEE_RATE) + STRIPE_FEE_FIXED_CENTS

// A separate charge for the Uber or delivery cost on a delivery day (cents throughout). Sales tax goes on
// the cost like it does on every delivery fee. Paying by Zelle or cash is cost + tax. Paying by card adds
// the processing fee on top, grossed up so that after Stripe takes its cut you are left with exactly cost + tax.
export function deliveryChargeQuote(pretaxCents, deliveryDate) {
  const pretax = Math.round(Number(pretaxCents) || 0)
  const tax = Math.round(pretax * taxRateFor(deliveryDate))
  const net = pretax + tax
  let card = Math.ceil((net + STRIPE_FEE_FIXED_CENTS) / (1 - STRIPE_FEE_RATE))
  while (card - stripeFeeCents(card) < net) card += 1 // never end up a cent short after Stripe's cut
  return { pretax_cents: pretax, tax_cents: tax, fee_cents: card - net, zelle_total_cents: net, card_total_cents: card, stripe_fee_cents: stripeFeeCents(card) }
}

// The delivery fee for ONE order: the amount the admin fixed on that order's payment row (when a
// customer paid a different amount), else the customer's usual fee. Every place that prices an
// order passes the payment row so the breakdown, email and totals agree.
export function deliveryFeeFor(profile, payment) {
  const fixed = payment?.delivery_override_cents
  return fixed == null ? messengerFeeFor(profile) : Number(fixed) / 100
}

// The delivery fee (cents) that makes this order's total equal what was actually received, with tax
// recalculated on food + delivery. Returns { delivery_cents, total_cents } or null when the money
// received doesn't even cover the food. total_cents can differ from the request by a cent when
// that exact total can't be reached (tax rounds to whole cents).
export function deliveryForReceived(price, receivedCents) {
  if (price.complimentary) return null
  const foodC = Math.round((price.subtotal - price.discount) * 100)
  const rate = price.taxRate || 0
  const totalFor = (d) => foodC + d + Math.round((foodC + d) * rate)
  const guess = Math.round(receivedCents / (1 + rate)) - foodC
  let best = null
  for (let d = guess - 3; d <= guess + 3; d++) {
    if (d < 0) continue
    const t = totalFor(d), miss = Math.abs(t - receivedCents)
    if (!best || miss < best.miss) best = { delivery_cents: d, total_cents: t, miss }
  }
  return best && best.miss <= 1 ? { delivery_cents: best.delivery_cents, total_cents: best.total_cents } : null
}

// The breakdown saved on a payment row when it's paid (cents): what the food, delivery, discount,
// tax and total were, so the order's history never shifts if prices change later.
export const paymentSnapshot = (price) => {
  const split = taxSplitCents(price)
  const delivery = Math.round(Number(price.messengerFee || 0) * 100)
  return {
    ...split,
    delivery_cents: delivery,
    food_cents: split.pretax_cents - delivery,
    discount_cents: Math.round(Number(price.discount || 0) * 100),
    due_cents: Math.round(Number(price.total) * 100)
  }
}

export function priceOrder({ entreeCount, saladCount, addOnsCost = 0, messengerFee = 0, discount = 0, basePrice = BASE_PRICE, complimentary = false, payBy = null, deliveryDate = null }) {
  const extraEntrees = Math.max(0, entreeCount - BASE_ENTREES)
  const extraSalads = Math.max(0, saladCount - BASE_SALADS)
  const entreeUpcharge = extraEntrees * EXTRA_ENTREE_PRICE
  const saladUpcharge = extraSalads * EXTRA_SALAD_PRICE
  const cardSurcharge = complimentary ? 0 : cardSurchargeFor(payBy)
  // New York: the card price is the price shown, and cash is a discount off it. listPrice is what the
  // customer sees as the package price; cashDiscount is what comes off it for Zelle or cash.
  const listPrice = basePrice + CARD_SURCHARGE
  const cashDiscount = complimentary ? 0 : CARD_SURCHARGE - cardSurcharge
  // Holiday weeks: exactly 2 entrées + 2 sides is $40 off the package (complimentary orders pay nothing anyway)
  const holidayOff = !complimentary && holidayPackageApplies(deliveryDate, entreeCount, saladCount) ? HOLIDAY_PACKAGE_OFF : 0
  const subtotal = basePrice + cardSurcharge - holidayOff + entreeUpcharge + saladUpcharge + addOnsCost
  // The holiday package is the offer: no codes, loyalty or credit on top of it
  const discountTaken = holidayOff > 0 ? 0 : Math.min(Math.max(Number(discount) || 0, 0), subtotal)
  const taxRate = complimentary ? 0 : taxRateFor(deliveryDate)
  const tax = cents((subtotal - discountTaken + messengerFee) * taxRate)
  return {
    basePrice,
    listPrice,
    cashDiscount,
    holidayOff,
    payBy,
    cardSurcharge,
    complimentary,
    extraEntrees,
    extraSalads,
    entreeUpcharge,
    saladUpcharge,
    addOnsCost,
    messengerFee,
    subtotal,
    discount: discountTaken,
    taxRate,
    tax,
    total: complimentary ? 0 : cents(subtotal - discountTaken + messengerFee + tax)
  }
}
