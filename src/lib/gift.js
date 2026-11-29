// The gift page (/gift): holiday promotion dates, packages and the small rules the form needs.
// Shared by the page, the home page block, the admin list and the emails.
import { CARD_PRICE, TAX_RATE, TAX_STARTS } from './pricing.js'

// The offer ends at 11:59 PM Eastern on December 5, 2026. After that the page stays up without it.
export const GIFT_PROMO_ENDS = '2026-12-05T23:59:59-05:00'
export const GIFT_PROMO_ENDS_LABEL = 'December 5'
// No discounting on gifts. The savings and the promotion box stay wired up but switched off, so a
// future offer is a matter of setting GIFT_PROMO_ENABLED and the savings below.
export const GIFT_PROMO_ENABLED = false
export const GIFT_PACKAGES = [
  { weeks: 1, savings: 0 },
  { weeks: 2, savings: 0 },
  { weeks: 3, savings: 0 },
  { weeks: 4, savings: 0 }
]
// First Monday a gift can start
export const GIFT_FIRST_MONDAY = '2026-12-07'

// The page copy (used as written in the brief)
export const GIFT_COPY = {
  headline: 'Give them one less thing to worry about.',
  body: [
    'As a holiday treat, just because, or for new parents, growing families, and loved ones going through a busy or difficult season: give the gift of delicious meals and a little more breathing room.',
    'We prepare the meals. You give the gift of being cared for.'
  ]
}
// Optional "what's the occasion" on the form
export const GIFT_OCCASIONS = ['New baby', 'Expecting', 'A busy season', 'A difficult time', 'Just because', 'Other']

// Which ad brought them: utm_* from the ad link, kept for the visit so a detour to the home page
// and back doesn't lose it, and saved with the request
export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']
export function readUtm(search = window.location.search) {
  const params = new URLSearchParams(search)
  const fromUrl = Object.fromEntries(UTM_KEYS.filter(k => params.get(k)).map(k => [k, params.get(k).slice(0, 200)]))
  try {
    if (Object.keys(fromUrl).length) { sessionStorage.setItem('dwc_utm', JSON.stringify(fromUrl)); return fromUrl }
    return JSON.parse(sessionStorage.getItem('dwc_utm') || '{}')
  } catch { return fromUrl }
}

export const giftPromoActive = (now = Date.now()) => GIFT_PROMO_ENABLED && now <= Date.parse(GIFT_PROMO_ENDS)
export const giftSavings = (weeks, now = Date.now()) =>
  giftPromoActive(now) ? (GIFT_PACKAGES.find(p => p.weeks === Number(weeks))?.savings || 0) : 0
export const giftPackagePrice = (weeks) => Number(weeks) * CARD_PRICE
// What the buyer pays: the package at the card price, less the savings, plus NY sales tax on each
// delivery week that falls on or after the tax start date, and a flat delivery charge per week.
export const GIFT_DELIVERY_PER_WEEK = 10
// The weeks are used within this long of the first delivery
export const GIFT_USE_WITHIN = 'three months'
export function giftTotal(weeks, firstDelivery, savings = 0) {
  const n = Number(weeks) || 0
  const listPrice = giftPackagePrice(n)
  const subtotal = Math.max(0, listPrice - (Number(savings) || 0))
  const delivery = n * GIFT_DELIVERY_PER_WEEK
  const perWeek = n ? (subtotal + delivery) / n : 0
  let taxedWeeks = 0
  if (firstDelivery) {
    const d = new Date(String(firstDelivery).slice(0, 10) + 'T12:00:00')
    for (let i = 0; i < n; i++) { if (ymd(d) >= TAX_STARTS) taxedWeeks++; d.setDate(d.getDate() + 7) }
  }
  const tax = Math.round(perWeek * taxedWeeks * TAX_RATE * 100) / 100
  return { weeks: n, listPrice, savings: listPrice - subtotal, subtotal, delivery, taxedWeeks, tax, total: Math.round((subtotal + delivery + tax) * 100) / 100 }
}

// Mondays a gift can start on: from the first Monday of the promotion, skipping any already past
export function giftMondays(count = 12, today = new Date()) {
  const out = []
  const todayYmd = ymd(today)
  const d = new Date(GIFT_FIRST_MONDAY + 'T12:00:00')
  while (out.length < count) {
    const s = ymd(d)
    if (s > todayYmd) out.push(s)
    d.setDate(d.getDate() + 7)
  }
  return out
}

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// 'Monday, December 7' from '2026-12-07', without a timezone shifting the day
export function giftDateLabel(value) {
  if (!value) return ''
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d, 12).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
}

// A Manhattan address: a 100xx–102xx ZIP, or the word itself
export const looksLikeManhattan = (address) => /\b10[0-2]\d\d\b/.test(address || '') || /manhattan/i.test(address || '')

export const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())
