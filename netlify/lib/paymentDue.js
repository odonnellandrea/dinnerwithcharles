// When to remind a customer whose order was confirmed before payment. Pure, so it can be tested.
//   'soon'  the day after the order was confirmed (once), while delivery is still ahead
//   'today' the morning of delivery, 8am New York or later (once)
// After delivery nobody is emailed: the admin collects from "Collect payment" on This Week.
export function nyClock(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) }
}

export function paymentDueStage({ deliveryDate, confirmedAt, reminderCount = 0, now = new Date() }) {
  const ny = nyClock(now)
  if (!deliveryDate || deliveryDate < ny.date) return null
  if (deliveryDate === ny.date) return ny.hour >= 8 && reminderCount < 2 ? 'today' : null
  return reminderCount < 1 && confirmedAt && new Date(confirmedAt).getTime() <= now.getTime() - 24 * 60 * 60 * 1000 ? 'soon' : null
}
