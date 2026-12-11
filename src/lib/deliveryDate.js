// The next Monday as "YYYY-MM-DD" in the admin's own time zone. Built from the local date parts
// rather than toISOString(), which gives the UTC date and in New York after 8pm is already tomorrow.
export function nextMonday(now = new Date()) {
  const monday = new Date(now)
  monday.setDate(now.getDate() + ((1 - now.getDay() + 7) % 7 || 7))
  const pad = (n) => String(n).padStart(2, '0')
  return `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`
}

// Has the delivery-day message opened for this order? Same moment as the "Happy delivery day" email:
// noon New York time on the delivery date, or any time after. Cancelled orders and unconfirmed ones
// (unpaid with a payment method chosen, which the email skips too) never open. An order the admin
// marked delivered always shows it.
export function reheatGuideOpen(order, payment, now = new Date()) {
  if (!order || order.status === 'cancelled') return false
  if (order.status === 'delivered') return true
  if (payment && payment.status === 'unpaid' && payment.method && !payment.confirmed_without_payment_at) return false
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(now).map(p => [p.type, p.value]))
  const today = `${parts.year}-${parts.month}-${parts.day}`
  const day = String(order.delivery_date || '').slice(0, 10)
  return !!day && (day < today || (day === today && Number(parts.hour) >= 12))
}
