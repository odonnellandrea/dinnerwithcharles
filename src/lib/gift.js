// The gift page (/gift): holiday promotion dates, packages and the small rules the form needs.
// Shared by the page, the home page block, the admin list and the emails.
import { CARD_PRICE } from './pricing.js'

// The offer ends at 11:59 PM Eastern on December 5, 2026. After that the page stays up without it.
export const GIFT_PROMO_ENDS = '2026-12-05T23:59:59-05:00'
export const GIFT_PROMO_ENDS_LABEL = 'December 5'
export const GIFT_PACKAGES = [
  { weeks: 2, savings: 15 },
  { weeks: 3, savings: 25 },
  { weeks: 4, savings: 40 }
]
// First Monday a gift can start
export const GIFT_FIRST_MONDAY = '2026-12-07'

// The two ways to give: the hero shows one at a time, chosen by tab (or ?for=care|food from an ad)
export const GIFT_OCCASIONS = [
  {
    key: 'care',
    tab: 'In a season of need',
    headline: 'Give them one less thing to worry about.',
    body: [
      'For new parents, growing families, and loved ones going through a busy or difficult season, give the gift of delicious meals and a little more breathing room.',
      'We prepare the meals. You give the gift of being cared for.'
    ]
  },
  {
    key: 'food',
    tab: 'For the love of good food',
    headline: 'Give the gift of a very good dinner.',
    body: [
      'For the friend who always picks the restaurant, the parents who taught you to cook, the couple who would rather stay in. A menu that changes every week, from a 25-ingredient Japanese beef curry to slow-roasted chicken with olives and dates, cooked from scratch and delivered each Monday.',
      'We cook. They sit down to something wonderful, week after week.'
    ]
  }
]
export const giftOccasion = (key) => GIFT_OCCASIONS.find(o => o.key === key) || GIFT_OCCASIONS[0]

export const giftPromoActive = (now = Date.now()) => now <= Date.parse(GIFT_PROMO_ENDS)
export const giftSavings = (weeks, now = Date.now()) =>
  giftPromoActive(now) ? (GIFT_PACKAGES.find(p => p.weeks === Number(weeks))?.savings || 0) : 0
export const giftPackagePrice = (weeks) => Number(weeks) * CARD_PRICE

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
