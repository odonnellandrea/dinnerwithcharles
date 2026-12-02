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
  const subtotal = basePrice + cardSurcharge + entreeUpcharge + saladUpcharge + addOnsCost
  const discountTaken = Math.min(Math.max(Number(discount) || 0, 0), subtotal)
  const taxRate = complimentary ? 0 : taxRateFor(deliveryDate)
  const tax = cents((subtotal - discountTaken + messengerFee) * taxRate)
  return {
    basePrice,
    listPrice,
    cashDiscount,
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
