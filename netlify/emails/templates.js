import { priceOrder, MESSENGER_FEE_RANGE, TAX_LABEL } from '../../src/lib/pricing.js'
import { formatWindows } from '../../src/lib/deliveryWindows.js'
import { deliveryOptionLabel } from '../../src/lib/deliveryOptions.js'
import { orderNumber } from '../../src/lib/orderNumber.js'
import { giftDateLabel, GIFT_USE_WITHIN } from '../../src/lib/gift.js'

const GREEN = '#083525'
const GOLD = '#D4A373'
const CREAM = '#faf8f3'
const BORDER = '#e0dbd1'
const MUTED = '#666666'
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// First name for greetings, or '' when there isn't one (older orders saved the email
// address as the customer name). Headings leave the name out rather than guess.
const firstName = (customerName) => {
  const first = (customerName || '').trim().split(/\s+/)[0]
  return first && !first.includes('@') ? first : ''
}
// "Dinner has arrived, Jiaqi." or just "Dinner has arrived."
const greet = (text, name) => (name ? `${text}, ${escapeHtml(name)}.` : `${text}.`)

// The Payment box of the confirmation: what happened, or what to do
function paymentLine(price, payment, memoName = '') {
  const memo = memoName ? `Put “${escapeHtml(memoName)}” in the memo so we can match it to your order.` : 'Put your name in the memo so we can match it to your order.'
  const p = (text) => `<p style="margin:0;font-size:15px;line-height:1.7;color:#333333;">${text}</p>`
  const total = `<strong style="color:${GREEN};">${money(price.total)}</strong>`
  if (price.complimentary) return p('This order is on us. Nothing to pay.')
  if (price.total <= 0) return p('Covered by your gift credit. Nothing to pay.')
  const m = payment?.method, st = payment?.status
  // Confirmed by the admin before payment (a regular customer): the order is on, the payment is due
  if (payment?.confirmed && st !== 'paid' && st !== 'processing') {
    const how = payment?.instructions ? escapeHtml(payment.instructions) : 'Zelle or cash'
    return p(`Your order is confirmed. Payment of ${total} is due: please send it by ${how}. ${memo} You can also pay by card from your order page.`)
  }
  if (m === 'card' && st === 'paid') return p(`Paid ${total} by card. Thank you.`)
  if (m === 'bank' && st === 'paid') return p(`Paid ${total} by bank transfer. Thank you.`)
  if (st === 'paid') return p(`Paid ${total}${m === 'zelle' ? ' by Zelle' : m === 'cash' ? ' in cash' : ''}. Thank you, your order is confirmed.`)
  if (m === 'bank') return p(`Your bank transfer of ${total} is on its way. It usually settles within four business days, and your order is confirmed in the meantime.`)
  if (m === 'card') return p(`Your card payment of ${total} is being confirmed.`)
  const how = payment?.instructions ? escapeHtml(payment.instructions) : 'Zelle or cash'
  return p(`To confirm this order, please send ${total} by ${how}. ${memo} We'll confirm as soon as it arrives.`)
}

const money = (n) => `${Number(n) < 0 ? "−" : ""}$${Math.abs(Number(n)).toFixed(2)}`

// delivery_date is a plain YYYY-MM-DD; format it without letting a timezone shift the day
export const formatDeliveryDate = (dateStr) => {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
}

const eyebrow = (text) =>
  `<p style="margin:0 0 10px 0;font-family:${FONT};font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${GOLD};font-weight:600;">${text}</p>`

const button = (href, label) => `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="background:${GREEN};">
      <a href="${href}" style="display:inline-block;padding:16px 32px;font-family:${FONT};font-size:14px;font-weight:600;letter-spacing:0.06em;color:${CREAM};text-decoration:none;">${label}</a>
    </td>
  </tr></table>`

function layout({ siteUrl, preheader, body }) {
  const logo = `${siteUrl}/Green%20Horizontal%20Logo.png`
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light only">
  <title>Dinner with Charles</title>
</head>
<body style="margin:0;padding:0;background:${CREAM};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${CREAM};">
    <tr><td align="center" style="padding:56px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
        <tr><td align="center" style="padding:0 0 40px 0;">
          <a href="${siteUrl}" style="display:inline-block;"><img src="${logo}" alt="Dinner with Charles" width="220" style="display:block;width:220px;max-width:100%;height:auto;border:0;"></a>
        </td></tr>
        <tr><td style="background:#ffffff;border:1px solid ${BORDER};border-top:4px solid ${GREEN};padding:56px 48px;font-family:${FONT};color:${MUTED};">
          ${body}
        </td></tr>
        <tr><td align="center" style="padding:40px 24px 0 24px;font-family:${FONT};font-size:12px;line-height:1.8;color:#999999;">
          <a href="${siteUrl}" style="color:${GREEN};text-decoration:underline;">Dinner with Charles</a> &middot; Dinner, taken care of<br>
          Questions? Just reply to this email, or message <a href="https://ig.me/m/dinnerwithcharles" style="color:${GREEN};">@dinnerwithcharles</a> on Instagram.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}

const ITEM_GROUPS = [
  { type: 'entree', label: 'Entrées' },
  { type: 'salad', label: 'Sides' },
  { type: 'addon', label: 'Add-ons' }
]

// rows: the Orders rows for one order_id (one row per item)
// payment: { method: card|bank|zelle|cash, status: paid|processing|unpaid|free, instructions } decides the
// price (card costs more) and the Payment box (paid, processing, or how to pay)
export function orderConfirmationEmail({ rows, siteUrl, messengerFee = 0, discount = 0, discountLabel = 'Referral discount', basePrice, complimentary = false, payment = null }) {
  const first = rows[0]
  const name = firstName(first.customer_name)
  const deliveryDate = formatDeliveryDate(first.delivery_date)

  const count = (type) => rows.filter(r => r.item_type === type).reduce((n, r) => n + Number(r.quantity || 0), 0)
  // add-on rows store the unit price in dollars
  const addOnsCost = rows.filter(r => r.item_type === 'addon').reduce((n, r) => n + Number(r.total_order_price || 0) * Number(r.quantity || 0), 0)
  const price = priceOrder({ entreeCount: count('entree'), saladCount: count('salad'), addOnsCost, messengerFee: Number(messengerFee) || 0, discount: Number(discount) || 0, deliveryDate: first.delivery_date, ...(basePrice != null ? { basePrice: Number(basePrice) } : {}), complimentary, payBy: payment?.method || null })

  const groups = ITEM_GROUPS.map(({ type, label }) => {
    const items = rows.filter(r => r.item_type === type)
    if (items.length === 0) return ''
    return `
      <p style="margin:32px 0 12px 0;font-size:13px;font-weight:600;color:${GREEN};letter-spacing:0.04em;">${label}</p>
      ${items.map(r => `
        <p style="margin:0 0 8px 0;font-size:15px;line-height:1.6;color:#333333;">
          <span style="display:inline-block;min-width:28px;color:${GOLD};font-weight:600;">${Number(r.quantity)}&times;</span>${escapeHtml(r.item_name)}
        </p>`).join('')}`
  }).join('')

  const priceRow = (label, amount) => `
    <tr>
      <td style="padding:6px 0;font-size:14px;color:${MUTED};">${label}</td>
      <td align="right" style="padding:6px 0;font-size:14px;color:${MUTED};">${money(amount)}</td>
    </tr>`

  // Nothing is confirmed until it's paid: an unpaid order is "received", a paid one "confirmed"
  const awaiting = !price.complimentary && price.total > 0 && payment && !payment.confirmed && payment.status !== 'paid' && payment.status !== 'processing' && payment.status !== 'free'
  const body = `
    ${eyebrow(awaiting ? 'Order received' : 'Order confirmed')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet(awaiting ? 'We have your order' : 'Thank you', name)}</h1>
    <p style="margin:0;font-size:16px;line-height:1.7;">${awaiting ? `It's saved for ${escapeHtml(deliveryDate)} and will be confirmed as soon as your payment arrives. The details are below.` : "Your order is in. Here's what's coming your way."}</p>
    ${orderNumber(first.order_id) ? `<p style="margin:12px 0 0 0;font-size:13px;color:${MUTED};">Order ${orderNumber(first.order_id)}</p>` : ''}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:40px 0 0 0;background:${CREAM};border:1px solid ${BORDER};">
      <tr>
        <td style="padding:24px 28px;vertical-align:top;">
          ${eyebrow('Delivery')}
          <p style="margin:0;font-size:17px;font-weight:600;color:${GREEN};">${escapeHtml(deliveryDate)}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:0 28px 24px 28px;vertical-align:top;">
          ${eyebrow('Your windows')}
          <p style="margin:0;font-size:15px;line-height:1.7;color:#333333;">${escapeHtml(formatWindows(first.delivery_time_slot))}</p>
        </td>
      </tr>
    </table>

    ${groups}

    ${first.special_notes ? `
      <p style="margin:32px 0 12px 0;font-size:13px;font-weight:600;color:${GREEN};letter-spacing:0.04em;">For the kitchen</p>
      <p style="margin:0;font-size:15px;line-height:1.7;color:#333333;">${escapeHtml(first.special_notes)}</p>` : ''}
    ${first.delivery_notes ? `
      <p style="margin:24px 0 12px 0;font-size:13px;font-weight:600;color:${GREEN};letter-spacing:0.04em;">Delivery notes</p>
      <p style="margin:0;font-size:15px;line-height:1.7;color:#333333;">${escapeHtml(first.delivery_notes)}</p>` : ''}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:40px 0 0 0;border-top:1px solid ${BORDER};">
      <tr><td colspan="2" style="padding-top:20px;"></td></tr>
      ${priceRow('Base package (3 entrées + 2 sides)', price.listPrice)}
      ${price.cashDiscount > 0 ? priceRow('Zelle or cash', -price.cashDiscount) : ''}
      ${price.holidayOff > 0 ? priceRow('Holiday package (2 entrées + 2 sides)', -price.holidayOff) : ''}
      ${price.entreeUpcharge > 0 ? priceRow(`Extra entrées (${price.extraEntrees})`, price.entreeUpcharge) : ''}
      ${price.saladUpcharge > 0 ? priceRow(`Extra sides (${price.extraSalads})`, price.saladUpcharge) : ''}
      ${price.addOnsCost > 0 ? priceRow('Add-ons', price.addOnsCost) : ''}
      ${price.discount > 0 ? priceRow(discountLabel, -price.discount) : ''}
      ${price.messengerFee > 0 ? priceRow('Messenger delivery (estimate, at cost)', price.messengerFee) : ''}
      ${price.tax > 0 ? priceRow(TAX_LABEL, price.tax) : ''}
      ${price.complimentary ? priceRow('Complimentary', -(price.subtotal - price.discount + price.messengerFee)) : ''}
      <tr>
        <td style="padding:20px 0 0 0;border-top:2px solid ${GOLD};font-size:16px;font-weight:700;color:${GREEN};">Total</td>
        <td align="right" style="padding:20px 0 0 0;border-top:2px solid ${GOLD};font-size:16px;font-weight:700;color:${GREEN};">${money(price.total)}</td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:32px 0 0 0;background:${CREAM};border:1px solid ${BORDER};">
      <tr><td style="padding:24px 28px;">
        ${eyebrow('Payment')}
        ${paymentLine(price, payment, first.customer_name && !String(first.customer_name).includes('@') ? first.customer_name : '')}
      </td></tr>
    </table>

    <div style="margin:48px 0 0 0;">
      ${button(siteUrl, 'View your order')}
    </div>`

  return {
    subject: awaiting ? `Your order for ${deliveryDate}: one step left to confirm it` : `Your Dinner with Charles order for ${deliveryDate}`,
    html: layout({ siteUrl, preheader: awaiting ? `Saved for ${deliveryDate}. Confirmed as soon as your payment arrives.` : `Confirmed for ${deliveryDate}. Here's everything on its way.`, body })
  }
}

// Same four steps as the landing page's "How it works"
const HOW_IT_WORKS = [
  ['A new menu each week', 'Every week we write a fresh menu of entrées, sides and extras, built around what’s in season.'],
  ['Choose what you love', 'Pick 3 entrées and 2 sides for your household. Want more? Add extra dishes or an add-on to round out the week.'],
  ['We cook from scratch', 'Every dish is cooked from scratch, fresh for delivery day, with the care we’d give our own family’s dinner.'],
  ['Delivered to your door', 'Choose the delivery windows that work for you. Every container comes labeled, with simple reheat instructions.']
]

// Sent once the admin approves a request to join
export function approvedEmail({ profile, siteUrl }) {
  const name = firstName(profile.first_name || profile.name)

  const body = `
    ${eyebrow('Approved')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet('Welcome to the table', name)}</h1>
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">You're in. Here's how ordering works:</p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;">
      ${HOW_IT_WORKS.map(([title, body], i) => `
      <tr>
        <td valign="top" style="padding:0 14px 14px 0;font-size:15px;font-weight:600;color:${GOLD};">${i + 1}.</td>
        <td valign="top" style="padding:0 0 14px 0;font-size:15px;line-height:1.6;"><strong style="color:${GREEN};">${title}.</strong> ${body}</td>
      </tr>`).join('')}
    </table>
    ${String(profile.delivery_option || '').split(',').includes('pickup') ? `<p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">Picking up in NoMad? We'll let you know when your order is ready and where to find us.</p>` : ''}
    ${profile.messenger_delivery ? `<p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">Since you're outside our walking range, your orders come by Uber messenger. We pass the cost through as charged, usually ${MESSENGER_FEE_RANGE} in Manhattan depending on delivery conditions, so the amount on your order is an estimate and may land a little higher or lower. If you'd rather pick up in NoMad, or have us deliver to an office or a friend's place within our range, just let us know. As more of your neighbors join, we hope to bring our own delivery to your area for a flat fee.</p>` : ''}
    <div style="margin:40px 0 0 0;">
      ${button(siteUrl, 'Sign in and order')}
    </div>
    <p style="margin:40px 0 0 0;font-size:13px;line-height:1.7;color:#999999;">Use the email and password you signed up with.</p>`

  return {
    subject: 'Welcome to Dinner with Charles',
    html: layout({ siteUrl, preheader: 'You\'re in. The weekly menu is waiting.', body })
  }
}

export function reheatGuideEmail({ rows, siteUrl }) {
  const first = rows[0]
  const name = firstName(first.customer_name)
  const deliveryDate = formatDeliveryDate(first.delivery_date)
  const link = `${siteUrl}/?reheat=${encodeURIComponent(first.delivery_date)}`

  const body = `
    ${eyebrow('Delivery day')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet('Happy delivery day', name)}</h1>
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">Your dinners for the week are cooked and ready to reheat. Your guide has simple steps for each dish, so it's here whenever you sit down to eat.</p>
    <p style="margin:0;font-size:16px;line-height:1.7;">Please refrigerate everything as soon as it's with you.</p>
    <div style="margin:40px 0 0 0;">
      ${button(link, 'Open your reheat guide')}
    </div>
    <p style="margin:40px 0 0 0;font-size:16px;line-height:1.7;">We hope you enjoy your meals.<br>Rob, Andy and Charles</p>
    <p style="margin:32px 0 0 0;font-size:13px;line-height:1.7;color:#999999;">You'll need to sign in to view your guide.</p>`

  return {
    subject: `Happy delivery day: your reheat guide for ${deliveryDate}`,
    html: layout({ siteUrl, preheader: 'Simple reheat steps for each dish, whenever you sit down to eat.', body })
  }
}

// "The menu is live" to one opted-in customer. Short on purpose: the menu itself lives on
// the site, so this just points them there. settings: the live delivery_settings row.
const NY = 'America/New_York'
const formatCloseTime = (iso) => {
  if (!iso) return ''
  const dt = new Date(iso)
  const date = dt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: NY })
  const time = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: NY })
  return `${date} at ${time}`
}

// One paragraph of the kitchen note. Lines starting with "- " become bullets; a bullet's text up to
// the first colon is its bold lead ("- Sales tax: New York asks us...").
function noteBlock(text, i, style = `font-size:15px;line-height:1.7;color:#333333;`, gap = 12) {
  const lines = String(text).split('\n').map(l => l.trim()).filter(Boolean)
  if (!lines.every(l => l.startsWith('- '))) return `<p style="margin:${i ? gap + 'px' : '0'} 0 0 0;${style}">${escapeHtml(lines.join(' '))}</p>`
  const items = lines.map(l => {
    const body = l.slice(2).trim(), m = body.match(/^([^:]{2,40}):\s*(.*)$/s)
    return `<li style="margin:0 0 10px 0;${style}">${m ? `<strong style="color:${GREEN};">${escapeHtml(m[1])}.</strong> ${escapeHtml(m[2])}` : escapeHtml(body)}</li>`
  }).join('')
  return `<ul style="margin:${i ? gap + 'px' : '0'} 0 0 0;padding:0 0 0 20px;">${items}</ul>`
}

export function menuLiveEmail({ profile, settings, siteUrl, menu = null }) {
  const name = firstName(profile.first_name || profile.name)
  const deliveryDate = formatDeliveryDate(settings.delivery_date)
  const closes = formatCloseTime(settings.order_close_datetime)
  // The sheet's email rows (or the intro, when there are none): this week's notes, paragraph by paragraph
  const notes = (menu?.emailNotes?.length ? menu.emailNotes : menu?.intro || []).flatMap(t => String(t).split(/\n\s*\n/)).map(t => t.trim()).filter(Boolean)

  const letter = !!menu?.emailNotes?.length
  const para = (t, i) => noteBlock(t, i, letter ? 'font-size:16px;line-height:1.75;color:#222222;' : undefined, letter ? 18 : 12)
  const orderLine = `<strong style="color:${GREEN};">Delivery ${deliveryDate}.</strong>${closes ? ` Orders close ${closes}.` : ''}`
  const signoff = `We can’t wait to cook for you.<br>Andy (Mom), Rob (Dad), and Charles (baby/toddler)`
  const footnote = `<p style="margin:40px 0 0 0;font-size:13px;line-height:1.7;color:#999999;">You're getting this because you asked for weekly menu announcements. You can change that any time in Settings.</p>`

  // A week with an "email" row in the sheet reads as a letter: no headline or boxed note, just the words.
  const body = letter ? `
    <p style="margin:0 0 18px 0;font-size:16px;line-height:1.75;color:#222222;">${name ? `Dear ${escapeHtml(name)},` : 'Hello,'}</p>
    ${notes.map((t, i) => para(t, i + 1)).join('')}
    <p style="margin:18px 0 0 0;font-size:16px;line-height:1.75;color:#222222;">${orderLine}</p>
    <div style="margin:28px 0 0 0;">
      ${button(siteUrl, 'See the menu and order')}
    </div>
    <p style="margin:32px 0 0 0;font-size:16px;line-height:1.75;color:#222222;">${signoff}</p>
    ${footnote}` : `
    ${eyebrow("This week's menu")}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet('This week’s menu is ready for you', name)}</h1>
    ${notes.length ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0 0;">
      <tr><td style="background:${CREAM};border-left:3px solid ${GOLD};padding:18px 22px;font-family:${FONT};">
        <p style="margin:0 0 8px 0;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${GOLD};font-weight:600;">A note from our kitchen</p>
        ${notes.map((t, i) => para(t, i)).join('')}
      </td></tr>
    </table>` : ''}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0 0;">
      <tr><td style="background:${CREAM};border:1px solid ${BORDER};padding:20px 24px;font-family:${FONT};font-size:15px;line-height:1.7;color:#333333;">
        ${orderLine}
      </td></tr>
    </table>
    <div style="margin:32px 0 0 0;">
      ${button(siteUrl, 'See the menu and order')}
    </div>
    <p style="margin:32px 0 0 0;font-size:16px;line-height:1.7;">${signoff}</p>
    ${footnote}`

  return {
    subject: `This week’s menu is ready for you`,
    html: layout({ siteUrl, preheader: `Delivery ${deliveryDate}. Order${closes ? ` by ${closes}` : ' now'}.`, body })
  }
}

// To the admin when someone requests to join (or resubmits). request: the users row.
const REQUEST_FIELDS = [
  ['Referral code', 'referral_code'],
  ['Heard about us', 'heard_about'],
  ['Heard about us (detail)', 'heard_about_detail'],
  ['Household', 'household_composition'],
  ['Delivery address', 'delivery_address'],
  ['Apartment', 'apartment'],
  ['Delivery options', 'delivery_option'],
  ['Phone', 'delivery_phone'],
  ['Allergies', 'allergies'],
  ['Health restrictions', 'health_restrictions'],
  ['Anything else', 'anything_else']
]

export function joinRequestEmail({ request, siteUrl }) {
  const name = [request.first_name, request.last_name].filter(Boolean).join(' ') || request.name || request.email
  const rows = REQUEST_FIELDS
    .map(([label, column]) => [label, column === 'delivery_option' ? deliveryOptionLabel(request[column]) : request[column]])
    .filter(([, value]) => value && String(value).trim())
    .map(([label, value]) => `
      <tr>
        <td style="padding:10px 16px 10px 0;border-bottom:1px solid ${BORDER};font-family:${FONT};font-size:13px;color:${MUTED};vertical-align:top;white-space:nowrap;">${label}</td>
        <td style="padding:10px 0;border-bottom:1px solid ${BORDER};font-family:${FONT};font-size:14px;line-height:1.6;color:#333333;">${escapeHtml(value)}</td>
      </tr>`).join('')

  const body = `
    ${eyebrow('Waiting for approval')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${escapeHtml(name)} wants to join.</h1>
    <p style="margin:0 0 24px 0;font-size:16px;line-height:1.7;">${escapeHtml(request.email)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${BORDER};">${rows}</table>
    <div style="margin:32px 0 0 0;">
      ${button(`${siteUrl}`, 'Review and approve')}
    </div>
    <p style="margin:32px 0 0 0;font-size:13px;line-height:1.7;color:#999999;">Sign in as admin and open the Approvals tab. Their full answers are on their card.</p>`

  return {
    subject: `New request to join: ${name}`,
    html: layout({ siteUrl, preheader: `${request.email} is waiting for approval.`, body })
  }
}

// To the admin when a customer places an order. rows: the Orders rows for that order_id;
// profile: the customer's users row (for address, phone and how they'd like to receive it).
// ------------------------------------------------------------------ Gift page (/gift)
// A details block for the gift emails: small-caps section headings, label and value on each row
const giftSection = (title, pairs) => {
  const rows = pairs.filter(([, value]) => value && String(value).trim()).map(([label, value]) => `
      <tr>
        <td style="padding:8px 16px 8px 0;font-family:${FONT};font-size:14px;color:${MUTED};vertical-align:top;width:150px;">${label}</td>
        <td style="padding:8px 0;font-family:${FONT};font-size:15px;line-height:1.6;color:#333333;font-weight:500;">${escapeHtml(value)}</td>
      </tr>`).join('')
  if (!rows) return ''
  return `
    <tr><td colspan="2" style="padding:22px 0 6px 0;font-family:${FONT};font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${GOLD};font-weight:600;border-bottom:1px solid ${BORDER};">${title}</td></tr>
    ${rows}`
}
const giftDetails = (sections) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0;">${sections.join('')}</table>`
const giftNoteBlock = (r) => r.gift_note ? `<blockquote style="margin:24px 0 0 0;padding:16px 20px;border-left:3px solid ${GOLD};background:${CREAM};font-size:16px;line-height:1.7;color:#333333;font-style:italic;">“${escapeHtml(r.gift_note)}”</blockquote>` : ''
// kept for the admin notice
const giftRows = (pairs) => pairs
  .filter(([, value]) => value && String(value).trim())
  .map(([label, value]) => `
      <tr>
        <td style="padding:10px 16px 10px 0;border-bottom:1px solid ${BORDER};font-family:${FONT};font-size:13px;color:${MUTED};vertical-align:top;white-space:nowrap;">${label}</td>
        <td style="padding:10px 0;border-bottom:1px solid ${BORDER};font-family:${FONT};font-size:14px;line-height:1.6;color:#333333;">${escapeHtml(value)}</td>
      </tr>`).join('')
const giftPackageLine = (r) => `${r.package_weeks}-week package${Number(r.promo_savings) > 0 ? ` (holiday savings ${money(r.promo_savings)})` : ''}`

// To the admin: a gift request from the gift page
export function giftRequestEmail({ request: r, siteUrl, paid = null }) {
  const rows = giftRows([
    ['Package', giftPackageLine(r)],
    ['Payment', paid ? `Paid ${money(paid.amount)} by card` : 'Not paid'],
    ['Occasion', r.occasion],
    ['First delivery', giftDateLabel(r.first_delivery)],
    ['From', `${r.buyer_name} · ${r.buyer_email} · ${r.buyer_phone}`],
    ['For', `${r.recipient_name} · ${r.recipient_phone}${r.recipient_email ? ` · ${r.recipient_email}` : ''}`],
    ['Address', [r.recipient_address, r.recipient_apartment].filter(Boolean).join(', ')],
    ['Building', r.recipient_building_notes],
    ['Allergies and dietary needs', r.allergies],
    ['Their note', r.gift_note],
    ['Anything else', r.anything_else],
    ['Came from', [r.utm_source, r.utm_medium, r.utm_campaign, r.utm_content].filter(Boolean).join(' · ')]
  ])
  const body = `
    ${eyebrow('Gift request')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${escapeHtml(r.buyer_name)} would like to gift ${escapeHtml(r.recipient_name)} ${r.package_weeks} weeks.</h1>
    <p style="margin:0 0 24px 0;font-size:16px;line-height:1.7;">${paid ? `Paid ${money(paid.amount)} by card. Reach out to ${escapeHtml(r.recipient_name)} to welcome them and set up their account, then link the gift to it on the Gifts tab.` : 'Not paid yet. Reach out to confirm the details and arrange payment, then mark it confirmed on the Gifts tab.'}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${BORDER};">${rows}</table>
    <div style="margin:32px 0 0 0;">${button(`${siteUrl}`, 'Open the Gifts tab')}</div>`
  return {
    subject: `${paid ? 'Gift paid' : 'Gift request'}: ${r.buyer_name} for ${r.recipient_name} (${r.package_weeks} weeks)`,
    html: layout({ siteUrl, preheader: `${r.buyer_name} would like to gift ${r.package_weeks} weeks of dinners, starting ${giftDateLabel(r.first_delivery)}.`, body })
  }
}

// To the buyer: we have the request, we'll be in touch to confirm and arrange payment
export function giftReceivedEmail({ request: r, siteUrl, paid = null }) {
  const name = (r.buyer_name || '').trim().split(/\s+/)[0]
  const who = escapeHtml(r.recipient_name)
  const weeks = `${r.package_weeks} week${r.package_weeks === 1 ? '' : 's'}`
  const details = giftDetails([
    giftSection('The gift', [
      ['Package', `${weeks} of dinners: 3 entrées and 2 sides each week`],
      ['First delivery', giftDateLabel(r.first_delivery)],
      ['Use by', `Within ${GIFT_USE_WITHIN} of the first delivery`],
      paid ? ['Paid', `${money(paid.amount)} by card, delivery included`] : null
    ].filter(Boolean)),
    giftSection('Delivering to', [
      ['Name', r.recipient_name],
      ['Address', [r.recipient_address, r.recipient_apartment].filter(Boolean).join(', ')],
      ['Building', r.recipient_building_notes],
      ['Phone', r.recipient_phone],
      ['Email', r.recipient_email]
    ]),
    giftSection('For the kitchen', [
      ['Allergies and dietary needs', r.allergies],
      ['Occasion', r.occasion],
      ['Anything else', r.anything_else]
    ])
  ])
  const body = paid ? `
    ${eyebrow('All set')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet('Thank you', name)}</h1>
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">What a lovely thing to do for ${who}. Your payment of <strong style="color:${GREEN};">${money(paid.amount)}</strong> is in, and ${who}’s ${weeks} of dinners are all set.</p>
    <p style="margin:0 0 8px 0;font-size:16px;line-height:1.7;">We’ll reach out to ${who} to welcome them and set everything up. You don’t need to do a thing. If you’d like to make any special requests or place the weekly orders for your recipient, please let us know. Here is everything you told us; if anything should change, simply reply to this email.</p>
    ${details}
    ${r.gift_note ? `<p style="margin:28px 0 0 0;font-size:13px;letter-spacing:0.16em;text-transform:uppercase;color:${GOLD};font-weight:600;">Your note, written by hand into the first delivery</p>${giftNoteBlock(r)}` : ''}
    <p style="margin:32px 0 0 0;font-size:16px;line-height:1.7;">Each Monday, ${who} will receive three entrées and two sides, cooked from scratch that weekend, labeled and ready to reheat, with a guide written for that week’s menu. The weeks are theirs to use within ${GIFT_USE_WITHIN} of the first delivery.</p>
    <p style="margin:24px 0 0 0;font-size:16px;line-height:1.7;">With warm wishes,<br>Andrea, Robert and Charles</p>` : `
    ${eyebrow('Gift request received')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet('Thank you', name)}</h1>
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">What a lovely thing to do for ${who}. We have your request and we’ll be in touch shortly to arrange payment. Nothing has been charged.</p>
    ${details}
    ${giftNoteBlock(r)}
    <p style="margin:24px 0 0 0;font-size:16px;line-height:1.7;">With warm wishes,<br>Andrea, Robert and Charles</p>`
  return {
    subject: paid ? `${r.recipient_name}’s dinners are all set` : `Your gift for ${r.recipient_name}: we have your request`,
    html: layout({ siteUrl, preheader: paid ? `Paid, and ${weeks} of dinners on the way to ${r.recipient_name} from ${giftDateLabel(r.first_delivery)}.` : `We’ll be in touch shortly to arrange payment.`, body })
  }
}

// To the recipient of a gift, once the admin has made their account: who gave it, what it is,
// and a link that signs them in to set a password
export function giftWelcomeEmail({ gift: g, profile, link, siteUrl }) {
  const name = (profile?.first_name || String(g.recipient_name || '').split(/\s+/)[0] || '').trim()
  const giver = String(g.buyer_name || '').trim().split(/\s+/)[0] || 'A friend'
  const body = `
    ${eyebrow('A gift for you')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet('Welcome to the table', name)}</h1>
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">${escapeHtml(g.buyer_name)} has given you <strong style="color:${GREEN};">${g.package_weeks} weeks of Dinner with Charles</strong>: three entrées and two sides each week, cooked from scratch by our kitchen and delivered to your door on Monday, starting ${escapeHtml(giftDateLabel(g.first_delivery))}.</p>
    ${g.gift_note ? `<blockquote style="margin:0 0 24px 0;padding:16px 20px;border-left:3px solid ${GOLD};background:${CREAM};font-size:16px;line-height:1.7;color:#333333;font-style:italic;">“${escapeHtml(g.gift_note)}”<br><span style="font-style:normal;color:${MUTED};font-size:14px;">— ${escapeHtml(g.buyer_name)}</span></blockquote>` : ''}
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">We’ve set up your account with the details ${escapeHtml(giver)} gave us. Tap below to choose a password, then take a minute to check your allergies and tastes so we cook around the right things from the first week.</p>
    <div style="margin:28px 0;">${button(link || siteUrl, 'Set your password and see the menu')}</div>
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">Each week the new menu arrives by email. Pick your three entrées and two sides by the closing time shown, and the gift covers it: nothing to pay. Anything beyond the package, such as an extra entrée, shows its price before you confirm. Your ${g.package_weeks} weeks are yours to use within ${GIFT_USE_WITHIN} of the first delivery, so skipping a week here and there is no trouble.</p>
    <p style="margin:24px 0 0 0;font-size:16px;line-height:1.7;">We can’t wait to cook for you.<br>Andrea, Robert and Charles</p>
    <p style="margin:32px 0 0 0;font-size:13px;line-height:1.7;color:#999999;">The link above works once. If it has expired, use “Forgot password” on ${escapeHtml(siteUrl.replace(/^https?:\/\//, ''))} with this email address.</p>`
  return {
    subject: `${g.buyer_name} has given you ${g.package_weeks} weeks of Dinner with Charles`,
    html: layout({ siteUrl, preheader: `Three entrées and two sides each Monday, starting ${giftDateLabel(g.first_delivery)}. Set your password to begin.`, body })
  }
}

// To a customer whose card checkout wasn't finished: the order is saved, not confirmed
export function paymentReminderEmail({ rows, siteUrl, total, method = 'card', instructions = '' }) {
  const first = rows[0]
  const name = firstName(first.customer_name)
  const deliveryDate = formatDeliveryDate(first.delivery_date)
  const payUrl = `${siteUrl}/?pay=${encodeURIComponent(first.order_id)}`
  const body = `
    ${eyebrow('Almost there')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet('Your order is saved, but not yet confirmed', name)}</h1>
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">Your order for ${escapeHtml(deliveryDate)} is waiting on its payment of <strong style="color:${GREEN};">${money(total)}</strong>. The kitchen can’t count it until the payment arrives.</p>
    ${method === 'card'
      ? `<p style="margin:0 0 28px 0;font-size:16px;line-height:1.7;">Finish paying below, or reply to this email if you’d rather pay by Zelle or cash.</p>${button(payUrl, 'Finish payment')}`
      : `<p style="margin:0 0 28px 0;font-size:16px;line-height:1.7;">Please send it by ${instructions ? escapeHtml(instructions) : 'Zelle or cash'}, with “${escapeHtml(first.customer_name && !String(first.customer_name).includes('@') ? first.customer_name : 'your name')}” in the memo so we can match it, and we’ll confirm the order as soon as it lands. Or pay by card below.</p>${button(payUrl, 'Pay by card instead')}`}
    ${orderNumber(first.order_id) ? `<p style="margin:28px 0 0 0;font-size:13px;color:${MUTED};">Order ${orderNumber(first.order_id)}</p>` : ''}`
  return {
    subject: `Your order for ${deliveryDate} isn’t confirmed yet`,
    html: layout({ siteUrl, preheader: 'Finish the card payment to confirm your order.', body })
  }
}

// To a customer: today's Uber/delivery cost, with a link to pay it by card (or Zelle/cash instead)
export function deliveryChargeEmail({ charge, siteUrl, zelleTotal, cardTotal, instructions = '' }) {
  const name = firstName(charge.customer_name)
  const deliveryDate = charge.delivery_date ? formatDeliveryDate(charge.delivery_date) : ''
  const body = `
    ${eyebrow('Delivery')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet('Your delivery fee', name)}</h1>
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">The courier for your Dinner with Charles delivery${deliveryDate ? ` on ${escapeHtml(deliveryDate)}` : ''} cost <strong style="color:${GREEN};">${money(zelleTotal)}</strong> with sales tax, passed along at cost.</p>
    <p style="margin:0 0 28px 0;font-size:16px;line-height:1.7;">Pay by card for ${money(cardTotal)} (that includes the card processing fee), or send ${money(zelleTotal)} by ${instructions ? escapeHtml(instructions) : 'Zelle or cash'} instead.</p>
    ${charge.pay_url ? button(charge.pay_url, 'Pay by card') : ''}
    ${charge.note ? `<p style="margin:28px 0 0 0;font-size:13px;color:${MUTED};">${escapeHtml(charge.note)}</p>` : ''}`
  return {
    subject: `Your delivery fee${deliveryDate ? ` for ${deliveryDate}` : ''}`,
    html: layout({ siteUrl, preheader: `Delivery fee ${money(zelleTotal)}. Pay by card or Zelle.`, body })
  }
}

// To a customer whose order the admin confirmed before payment: the order is on, the payment is due.
// stage 'soon' = the day after confirming, 'today' = the morning of delivery.
export function paymentDueEmail({ rows, siteUrl, total, stage = 'soon', instructions = '' }) {
  const first = rows[0]
  const name = firstName(first.customer_name)
  const deliveryDate = formatDeliveryDate(first.delivery_date)
  const payUrl = `${siteUrl}/?pay=${encodeURIComponent(first.order_id)}`
  const memoName = first.customer_name && !String(first.customer_name).includes('@') ? first.customer_name : 'your name'
  const body = `
    ${eyebrow('Payment due')}
    <h1 style="margin:0 0 20px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${greet(stage === 'today' ? 'Your dinners arrive today' : 'A quick reminder about payment', name)}</h1>
    <p style="margin:0 0 16px 0;font-size:16px;line-height:1.7;">${stage === 'today' ? `Your order is on its way today, ${escapeHtml(deliveryDate)}.` : `Your order for ${escapeHtml(deliveryDate)} is confirmed.`} Payment of <strong style="color:${GREEN};">${money(total)}</strong> is still due.</p>
    <p style="margin:0 0 28px 0;font-size:16px;line-height:1.7;">Please send it by ${instructions ? escapeHtml(instructions) : 'Zelle or cash'} with “${escapeHtml(memoName)}” in the memo, or pay by card below. If you've already paid, thank you, and please ignore this.</p>
    ${button(payUrl, 'Pay by card')}
    ${orderNumber(first.order_id) ? `<p style="margin:28px 0 0 0;font-size:13px;color:${MUTED};">Order ${orderNumber(first.order_id)}</p>` : ''}`
  return {
    subject: stage === 'today' ? `Payment due for today's delivery` : `Payment due for your ${deliveryDate} order`,
    html: layout({ siteUrl, preheader: `Payment of ${money(total)} is due for your ${deliveryDate} order.`, body })
  }
}

export function orderNoticeEmail({ rows, profile = {}, messengerFee = 0, discount = 0, discountCodes = [], basePrice, complimentary = false, siteUrl }) {
  const first = rows[0]
  const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ') || (first.customer_name && !first.customer_name.includes('@') ? first.customer_name : '') || first.email
  const deliveryDate = formatDeliveryDate(first.delivery_date)

  const count = (type) => rows.filter(r => r.item_type === type).reduce((n, r) => n + Number(r.quantity || 0), 0)
  const addOnsCost = rows.filter(r => r.item_type === 'addon').reduce((n, r) => n + Number(r.total_order_price || 0) * Number(r.quantity || 0), 0)
  const price = priceOrder({ entreeCount: count('entree'), saladCount: count('salad'), addOnsCost, messengerFee: Number(messengerFee) || 0, discount: Number(discount) || 0, deliveryDate: first.delivery_date, ...(basePrice != null ? { basePrice: Number(basePrice) } : {}), complimentary })

  const groups = ITEM_GROUPS.map(({ type, label }) => {
    const items = rows.filter(r => r.item_type === type)
    if (items.length === 0) return ''
    return `
      <p style="margin:28px 0 10px 0;font-size:13px;font-weight:600;color:${GREEN};letter-spacing:0.04em;">${label}</p>
      ${items.map(r => `
        <p style="margin:0 0 6px 0;font-size:15px;line-height:1.6;color:#333333;">
          <span style="display:inline-block;min-width:28px;color:${GOLD};font-weight:600;">${Number(r.quantity)}&times;</span>${escapeHtml(r.item_name)}
        </p>`).join('')}`
  }).join('')

  const detail = (label, value) => value && String(value).trim() ? `
      <tr>
        <td style="padding:9px 16px 9px 0;border-bottom:1px solid ${BORDER};font-family:${FONT};font-size:13px;color:${MUTED};vertical-align:top;white-space:nowrap;">${label}</td>
        <td style="padding:9px 0;border-bottom:1px solid ${BORDER};font-family:${FONT};font-size:14px;line-height:1.6;color:#333333;">${escapeHtml(value)}</td>
      </tr>` : ''

  const body = `
    ${eyebrow('New order')}
    <h1 style="margin:0 0 8px 0;font-size:28px;line-height:1.25;font-weight:600;color:${GREEN};">${escapeHtml(name)} placed an order.</h1>
    <p style="margin:0 0 28px 0;font-size:16px;line-height:1.7;">${price.complimentary ? 'Complimentary' : money(price.total)} for delivery ${escapeHtml(deliveryDate)}.</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${BORDER};">
      ${detail('Order number', orderNumber(first.order_id))}
      ${detail('Delivery', deliveryDate)}
      ${detail('Windows', formatWindows(first.delivery_time_slot))}
      ${detail('Email', first.email)}
      ${detail('Phone', profile.delivery_phone)}
      ${detail('Address', [profile.delivery_address, profile.apartment && `Apt ${profile.apartment}`].filter(Boolean).join(', '))}
      ${detail('Gets it by', profile.delivery_option ? deliveryOptionLabel(profile.delivery_option) : '')}
      ${detail('Pays by', profile.payment_method)}
      ${detail('For the kitchen', first.special_notes)}
      ${detail('Delivery notes', first.delivery_notes)}
    </table>

    ${groups}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:32px 0 0 0;border-top:1px solid ${BORDER};">
      <tr><td colspan="2" style="padding-top:12px;"></td></tr>
      <tr><td style="padding:5px 0;font-size:14px;color:${MUTED};">Base package</td><td align="right" style="padding:5px 0;font-size:14px;color:${MUTED};">${money(price.listPrice)}</td></tr>
      ${price.cashDiscount > 0 ? `<tr><td style="padding:5px 0;font-size:14px;color:${MUTED};">Zelle or cash</td><td align="right" style="padding:5px 0;font-size:14px;color:${MUTED};">${money(-price.cashDiscount)}</td></tr>` : ''}
      ${price.holidayOff > 0 ? `<tr><td style="padding:5px 0;font-size:14px;color:${MUTED};">Holiday package (2 entrées + 2 sides)</td><td align="right" style="padding:5px 0;font-size:14px;color:${MUTED};">${money(-price.holidayOff)}</td></tr>` : ''}
      ${price.entreeUpcharge > 0 ? `<tr><td style="padding:5px 0;font-size:14px;color:${MUTED};">Extra entrées (${price.extraEntrees})</td><td align="right" style="padding:5px 0;font-size:14px;color:${MUTED};">${money(price.entreeUpcharge)}</td></tr>` : ''}
      ${price.saladUpcharge > 0 ? `<tr><td style="padding:5px 0;font-size:14px;color:${MUTED};">Extra sides (${price.extraSalads})</td><td align="right" style="padding:5px 0;font-size:14px;color:${MUTED};">${money(price.saladUpcharge)}</td></tr>` : ''}
      ${price.addOnsCost > 0 ? `<tr><td style="padding:5px 0;font-size:14px;color:${MUTED};">Add-ons</td><td align="right" style="padding:5px 0;font-size:14px;color:${MUTED};">${money(price.addOnsCost)}</td></tr>` : ''}
      ${price.discount > 0 ? `<tr><td style="padding:5px 0;font-size:14px;color:${MUTED};">Discount${discountCodes.length ? ` (${escapeHtml(discountCodes.join(', '))})` : ''}</td><td align="right" style="padding:5px 0;font-size:14px;color:${MUTED};">${money(-price.discount)}</td></tr>` : ''}
      ${price.messengerFee > 0 ? `<tr><td style="padding:5px 0;font-size:14px;color:${MUTED};">Messenger delivery (estimate)</td><td align="right" style="padding:5px 0;font-size:14px;color:${MUTED};">${money(price.messengerFee)}</td></tr>` : ''}
      ${price.tax > 0 ? `<tr><td style="padding:5px 0;font-size:14px;color:${MUTED};">${TAX_LABEL}</td><td align="right" style="padding:5px 0;font-size:14px;color:${MUTED};">${money(price.tax)}</td></tr>` : ''}
      <tr>
        <td style="padding:14px 0 0 0;border-top:2px solid ${GOLD};font-size:16px;font-weight:700;color:${GREEN};">Total</td>
        <td align="right" style="padding:14px 0 0 0;border-top:2px solid ${GOLD};font-size:16px;font-weight:700;color:${GREEN};">${money(price.total)}</td>
      </tr>
    </table>

    <div style="margin:36px 0 0 0;">
      ${button(siteUrl, 'Open orders')}
    </div>`

  return {
    subject: `New order: ${name}, ${money(price.total)} for ${deliveryDate}`,
    html: layout({ siteUrl, preheader: `${orderNumber(first.order_id)} · ${name} · ${count('entree')} entrées, ${count('salad')} sides`, body })
  }
}
