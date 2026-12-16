import React, { useState, useEffect, useRef } from 'react'
import { supabase, previewMode } from '../lib/supabase'
import ReheatInstructions from './ReheatInstructions'
import NotificationSettings from './NotificationSettings'
import PasswordForm from './PasswordForm'
import ProfileDetails from './ProfileDetails'
import GuestHeader from './GuestHeader'
import AwayDates from './AwayDates'
import { formatRange, isAwayOn } from '../lib/awayDates'
import StayInTouchPrompt from './StayInTouchPrompt'
import IntakePrompt from './IntakePrompt'
import { TIME_SLOTS, serializeWindows, formatWindows } from '../lib/deliveryWindows'
import { priceOrder, EXTRA_ENTREE_PRICE, EXTRA_SALAD_PRICE, CARD_SURCHARGE, messengerFeeFor, pricingFor, TAX_LABEL, taxRateFor, isHolidayWeek, holidayPackageApplies, HOLIDAY_PACKAGE_OFF, HOLIDAY_ENTREES, HOLIDAY_SALADS } from '../lib/pricing'
import { normalizeCode, formatCents } from '../lib/referral'
import { downloadPdf } from '../lib/downloadPdf'
import { fetchSheetMenu, getCachedSheetMenu } from '../lib/sheetMenu'
import { reheatGuideOpen } from '../lib/deliveryDate'

const INSTAGRAM_DM_URL = 'https://ig.me/m/dinnerwithcharles'

// delivery_date is a plain YYYY-MM-DD; parse as local so it doesn't shift a day in US timezones
const formatDeliveryDate = (dateStr) => {
  if (!dateStr) return ''
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
}

// Customer-facing wording. Orders are stored as 'pending' (the RLS insert policy
// requires it), but to a customer a placed order is confirmed. Admin shows raw values.
const CUSTOMER_STATUS_LABELS = {
  pending: 'Confirmed',
  confirmed: 'Confirmed',
  delivered: 'Delivered',
  cancelled: 'Cancelled'
}
const customerStatusLabel = (status) => CUSTOMER_STATUS_LABELS[String(status || '').toLowerCase()] || 'Confirmed'

const formatCloseDatetime = (iso) => {
  if (!iso) return ''
  const dt = new Date(iso)
  const date = dt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  const time = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${date} at ${time}`
}

// The "Have a code?" box at checkout is hidden until referral codes are being handed out.
// Codes entered on the join form still apply on their own.
const CHECKOUT_CODES = true

// What a customer sees when the card page can't open. The reason is logged, not shown.
const CARD_UNAVAILABLE = 'Card payments aren’t available right now. Your order is saved: you can pay by Zelle or cash, or try the card again from Order History shortly.'

export default function GuestApp({ user, onLogout, onAdmin }) {
  const [screen, setScreen] = useState('menu')
  const [menuItems, setMenuItems] = useState([])
  const [selectedEntrees, setSelectedEntrees] = useState({})
  const [selectedSalads, setSelectedSalads] = useState({})
  const [selectedAddOns, setSelectedAddOns] = useState({})
  const [deliveryDate, setDeliveryDate] = useState(null)
  const [orderCloseDatetime, setOrderCloseDatetime] = useState(null)
  const [noLiveMenu, setNoLiveMenu] = useState(false)
  const [deliveryTimeSlot, setDeliveryTimeSlot] = useState([])
  const [specialNotes, setSpecialNotes] = useState('') // for the kitchen
  const [deliveryNotes, setDeliveryNotes] = useState('') // for the drop-off
  const [survey, setSurvey] = useState(null)
  const [surveyResponse, setSurveyResponse] = useState('')
  const [surveySubmitted, setSurveySubmitted] = useState(false)
  const [surveyError, setSurveyError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [orderHistory, setOrderHistory] = useState([])
  const [reheatDate, setReheatDate] = useState(null)
  // One-time opt-in ask for customers who joined before the choices existed
  const [prefsPrompt, setPrefsPrompt] = useState(null) // null | { phone, smsOptIn }
  const [intakeProfile, setIntakeProfile] = useState(null) // the profile, while users.intake_pending is set (a gift recipient's first visit)
  // From the users profile; the sign-in account itself carries no name
  const [profileName, setProfileName] = useState('')
  // Outside the walking range: orders come by Uber messenger and the fee is added
  const [messengerFee, setMessengerFee] = useState(0)
  const [pricing, setPricing] = useState(pricingFor(null)) // base package price and complimentary, from the profile
  // How they pay: card and bank go through Stripe after the order is saved; zelle (Zelle or cash)
  // confirms straight away and is settled by hand. Remembered on the profile.
  const [payBy, setPayBy] = useState('zelle')
  const [paying, setPaying] = useState(false)
  const [payments, setPayments] = useState({}) // order_id -> order_payments row (their own)
  const [payNotice, setPayNotice] = useState(null) // { kind: 'paid' | 'pay', orderId } after coming back from Stripe
  const [awayRanges, setAwayRanges] = useState([]) // their away dates, for "not ordering this week"
  const [skipBusy, setSkipBusy] = useState(false)
  // From the referral_codes migration: { newCents, creditCents } this customer could take off an order
  const [pendingDiscount, setPendingDiscount] = useState({ newCents: 0, creditCents: 0, loyaltyCents: 0, loyaltyCode: null, hasCode: false })
  const [checkoutCode, setCheckoutCode] = useState('')
  const [checkoutCodeNote, setCheckoutCodeNote] = useState(null) // { ok, text }
  const [applyingCode, setApplyingCode] = useState(false)
  const [downloadingMenu, setDownloadingMenu] = useState(false)

  useEffect(() => {
    fetchLiveMenu()
    fetchOrderHistory()
    checkNotificationPrefs()
    fetchPendingDiscount()
    fetchAwayRanges()

    // Back from Stripe: /?paid=ORDER (payment done) or /?pay=ORDER (they left without paying)
    const params = new URLSearchParams(window.location.search)
    if (params.get('paid') || params.get('pay')) {
      setPayNotice({ kind: params.get('paid') ? 'paid' : 'pay', orderId: params.get('paid') || params.get('pay') })
      setScreen('history')
      window.history.replaceState(null, '', window.location.pathname)
    }

    // Deep link from the delivered email: /?reheat=YYYY-MM-DD
    const reheat = new URLSearchParams(window.location.search).get('reheat')
    if (/^\d{4}-\d{2}-\d{2}$/.test(reheat || '')) {
      setReheatDate(reheat)
      setScreen('reheat')
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  useEffect(() => {
    if (deliveryDate) {
      fetchSurvey(deliveryDate)
    }
  }, [deliveryDate])

  // Back from Stripe with ?paid: Stripe tells us separately (the webhook) and that can take a few
  // seconds, so re-read the payment rows until the order shows paid, for up to a minute.
  const paidConfirmed = payNotice?.kind === 'paid' && payments[payNotice.orderId]?.status === 'paid'
  // Ask Stripe directly whether the session was paid (and finish the order if so), so a missed
  // webhook can't leave a paid order looking unpaid
  const syncPayment = async (orderId) => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      await fetch('/.netlify/functions/payment-sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify({ orderId }) })
    } catch (err) { console.error('payment-sync:', err) }
    await fetchOrderHistory()
  }
  // Any card order still showing unpaid that has a Stripe session gets checked once per visit too
  // (the customer may have paid and closed the tab before the site heard back)
  const syncedOnce = useRef(new Set())
  useEffect(() => {
    Object.values(payments).forEach(p => {
      if (p.status === 'unpaid' && p.method === 'card' && p.stripe_session_id && !syncedOnce.current.has(p.order_id)) {
        syncedOnce.current.add(p.order_id)
        syncPayment(p.order_id)
      }
    })
  }, [payments])
  useEffect(() => {
    if (payNotice?.kind !== 'paid' || paidConfirmed) return
    syncPayment(payNotice.orderId)
    let tries = 0
    const t = setInterval(() => { tries += 1; syncPayment(payNotice.orderId); if (tries >= 12) clearInterval(t) }, 5000)
    return () => clearInterval(t)
  }, [payNotice, paidConfirmed])

  // Drop anything in the cart that isn't on the menu any more (the menu changed since the
  // copy we showed first), so the total never counts a dish the customer can't see
  const pruneSelections = (menu) => {
    const keep = (items) => (selected) => {
      const ids = new Set((items || []).map(item => item.id))
      const kept = Object.entries(selected).filter(([id]) => ids.has(id))
      return kept.length === Object.keys(selected).length ? selected : Object.fromEntries(kept)
    }
    setSelectedEntrees(keep(menu.entrees))
    setSelectedSalads(keep(menu.salads))
    setSelectedAddOns(keep(menu.addOns))
  }

  const fetchLiveMenu = async () => {
    setLoading(true)
    setError('')

    // Download the menu sheet now, alongside the live-date lookup, instead of after it.
    // The catch only stops a failure being reported twice when we leave early below.
    const freshMenu = fetchSheetMenu()
    freshMenu.catch(() => {})

    try {
      // Normally exactly one date is live. If more than one ever is, use the latest rather than failing.
      const { data: liveRows, error: liveError } = await supabase
        .from('delivery_settings')
        .select('delivery_date, order_close_datetime')
        .eq('is_live', true)
        .order('delivery_date', { ascending: false })
        .limit(1)
      if (liveError) throw liveError
      const deliverySettings = liveRows?.[0]

      if (!deliverySettings) {
        setNoLiveMenu(true)
        setLoading(false)
        return
      }

      const liveDate = deliverySettings.delivery_date
      setDeliveryDate(liveDate)
      setOrderCloseDatetime(deliverySettings.order_close_datetime)

      // The menu itself comes from the Google Sheet. Show the copy from the last visit straight
      // away if there is one, then swap in the fresh copy when it arrives.
      const cached = getCachedSheetMenu()
      if (cached) {
        setMenuItems(cached)
        setLoading(false)
      }
      try {
        const fresh = await freshMenu
        setMenuItems(fresh)
        if (cached) pruneSelections(fresh)
      } catch (err) {
        if (!cached) throw err
        console.error('Could not refresh the menu, showing the last copy:', err)
      }
    } catch (err) {
      setError("We couldn't load this week's menu. Please refresh the page.")
      console.error('Failed to load menu:', err)
    } finally {
      setLoading(false)
    }
  }

  // If the away_dates table isn't there yet, the skip link simply doesn't show
  const fetchAwayRanges = async () => {
    const { data, error } = await supabase.from('away_dates').select('*').eq('user_id', user.id)
    setAwayRanges(error ? null : (data || []))
  }

  // One tap: "not ordering this week" adds an away entry for the delivery day; tapping again removes it
  const toggleSkipWeek = async () => {
    if (!deliveryDate || skipBusy) return
    setSkipBusy(true)
    const mine = (awayRanges || []).filter(r => r.starts_on === deliveryDate && r.ends_on === deliveryDate)
    if (mine.length) await supabase.from('away_dates').delete().in('id', mine.map(r => r.id))
    else await supabase.from('away_dates').insert({ user_id: user.id, email: user.email, starts_on: deliveryDate, ends_on: deliveryDate, note: 'Not ordering this week' })
    await fetchAwayRanges()
    setSkipBusy(false)
  }

  // What a referral code or earned credit would take off. If the migration isn't run, no discount.
  const fetchPendingDiscount = async () => {
    const { data, error } = await supabase.rpc('my_pending_discount')
    if (error || !data) { setPendingDiscount({ newCents: 0, creditCents: 0, loyaltyCents: 0, loyaltyCode: null, hasCode: true }); return }
    setPendingDiscount({ newCents: Number(data.new_customer_cents) || 0, creditCents: Number(data.credit_cents) || 0, loyaltyCents: Number(data.loyalty_cents) || 0, loyaltyCode: data.loyalty_code || null, hasCode: data.has_code === true })
  }

  // "Have a code?" at checkout, for someone who joined without one
  const applyCheckoutCode = async () => {
    const code = normalizeCode(checkoutCode)
    if (!code) return
    setApplyingCode(true)
    setCheckoutCodeNote(null)
    const { data, error } = await supabase.rpc('attach_referral_code', { c: code })
    setApplyingCode(false)
    if (error || !data) { setCheckoutCodeNote({ ok: false, text: "Sorry, we couldn't check that code. Please try again." }); return }
    if (data.ok) {
      setCheckoutCode('')
      setCheckoutCodeNote({ ok: true, text: data.loyalty_cents > 0 ? `✓ Code applied: ${formatCents(data.loyalty_cents)} off every order, for as long as it runs.` : data.discount_cents > 0 ? `✓ Code applied: ${formatCents(data.discount_cents)} off this order.` : '✓ Code applied.' })
      await fetchPendingDiscount()
      return
    }
    const reasons = {
      already_has_code: 'You already have a code on your account.',
      own_code: "That's your own code. Share it with a friend instead.",
      not_yours: 'That code belongs to another account.',
      invalid: "We don't recognise that code, or it's no longer available."
    }
    setCheckoutCodeNote({ ok: false, text: reasons[data.reason] || "We couldn't use that code." })
  }

  // Ask once if they've never been asked. If the column doesn't exist yet
  // (migration not run) the query errors and we simply don't ask.
  const checkNotificationPrefs = async () => {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', user.id)
      .single()
    if (data?.name) setProfileName(data.name)
    setMessengerFee(messengerFeeFor(data))
    setPricing(pricingFor(data))
    if (data?.pay_by) setPayBy(data.pay_by === 'card' ? 'card' : 'zelle')
    setIntakeProfile(data?.intake_pending === true ? data : null)
    // Ask once about email/text updates. Needs the notification_prefs_set_at column
    // (20261013_notification_prefs_set_at.sql); without it the prompt could never be dismissed.
    if (!error && data && 'notification_prefs_set_at' in data && !data.notification_prefs_set_at) {
      setPrefsPrompt({ phone: data.phone_number || data.delivery_phone || '', smsOptIn: data.sms_opt_in === true })
    }
  }

  const fetchSurvey = async (date) => {
    try {
      const { data } = await supabase
        .from('surveys')
        .select('*')
        .eq('delivery_date', date)
        .eq('is_active', true)
        .single()
      if (data) setSurvey(data)
    } catch (err) {
      setSurvey(null)
    }
  }

  const fetchOrderHistory = async () => {
    if (!user?.id) return
    
    try {
      const { data } = await supabase
        .from('Orders')
        .select('*')
        .eq('email', user.email)
        .order('created_at', { ascending: false })
      
      if (data) {
        const grouped = {}
        data.forEach(row => {
          if (!grouped[row.order_id]) {
            grouped[row.order_id] = { order_id: row.order_id, delivery_date: row.delivery_date, delivery_time_slot: row.delivery_time_slot, status: row.status, items: [] }
          }
          grouped[row.order_id].items.push(row)
        })
        // Newest delivery first; YYYY-MM-DD strings sort correctly as text
        setOrderHistory(Object.values(grouped).sort((a, b) => String(b.delivery_date || '').localeCompare(String(a.delivery_date || ''))))
      }
      // Paid, processing or still owed, per order (missing row and no Stripe = settled by hand)
      const { data: pays } = await supabase.from('order_payments').select('*').eq('email', user.email)
      if (pays) setPayments(Object.fromEntries(pays.map(r => [r.order_id, r])))
    } catch (err) {
      console.error('Failed to load order history:', err)
    }
  }

  const handleAddToCart = (itemId, itemType) => {
    if (itemType === 'entree') {
      const count = selectedEntrees[itemId] || 0
      setSelectedEntrees({ ...selectedEntrees, [itemId]: count + 1 })
    } else if (itemType === 'salad') {
      const count = selectedSalads[itemId] || 0
      setSelectedSalads({ ...selectedSalads, [itemId]: count + 1 })
    } else {
      const count = selectedAddOns[itemId] || 0
      setSelectedAddOns({ ...selectedAddOns, [itemId]: count + 1 })
    }
  }

  const handleRemoveFromCart = (itemId, itemType) => {
    if (itemType === 'entree') {
      const updated = { ...selectedEntrees }
      if (updated[itemId] > 1) {
        updated[itemId]--
      } else {
        delete updated[itemId]
      }
      setSelectedEntrees(updated)
    } else if (itemType === 'salad') {
      const updated = { ...selectedSalads }
      if (updated[itemId] > 1) {
        updated[itemId]--
      } else {
        delete updated[itemId]
      }
      setSelectedSalads(updated)
    } else {
      const updated = { ...selectedAddOns }
      if (updated[itemId] > 1) {
        updated[itemId]--
      } else {
        delete updated[itemId]
      }
      setSelectedAddOns(updated)
    }
  }

  const handleCheckout = () => {
    if (Object.keys(selectedEntrees).length === 0 || Object.keys(selectedSalads).length === 0) {
      alert('Please select items before reviewing')
      return
    }
    if (deliveryTimeSlot.length === 0) {
      alert('Please select at least one delivery window')
      return
    }
    // Pick up a messenger fee or price the admin changed since this page was opened
    supabase.from('users').select('*').eq('id', user.id).single()
      .then(({ data }) => { if (data) { setMessengerFee(messengerFeeFor(data)); setPricing(pricingFor(data)) } })
    setScreen('review')
  }

  // Best effort: a failed email shouldn't stop the order from going through
  // Opens Stripe Checkout for an order. Returns true once the browser is on its way there.
  const startCheckout = async (orderId, method) => {
    setPaying(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/.netlify/functions/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ order_id: orderId, pay_by: method })
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok || !body.url) { console.error('Card checkout failed:', body.error || res.status); alert(CARD_UNAVAILABLE + '\n\nDetails: ' + (body.error || res.status)); return false }
      window.location.assign(body.url)
      return true
    } catch (err) {
      console.error('Card checkout failed:', err); alert(CARD_UNAVAILABLE + '\n\nDetails: ' + err.message)
      return false
    } finally {
      setPaying(false)
    }
  }

  // They'd rather settle by Zelle or cash: the order becomes a hand-settled one (confirmed
  // on trust) and the confirmation with payment instructions goes out
  const switchToZelle = async (orderId) => {
    setPayNotice(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      await fetch('/.netlify/functions/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ type: 'order_confirmation', order_id: orderId, pay_by: 'zelle' })
      })
    } catch (err) { console.error('Confirmation email failed:', err) }
    await fetchOrderHistory()
    alert('Noted. Your order is saved and will be confirmed as soon as your payment arrives. Details are in your email.')
  }

  const sendConfirmationEmail = async (orderId, payByMethod) => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/.netlify/functions/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ type: 'order_confirmation', order_id: orderId, ...(payByMethod ? { pay_by: payByMethod } : {}) })
      })
      if (!res.ok) console.error('Confirmation email failed:', await res.text())
    } catch (err) {
      console.error('Confirmation email failed:', err)
    }
  }

  const handleConfirmOrder = async () => {
    try {
      const { data: existing } = await supabase
        .from('Orders')
        .select('order_id')
        .eq('email', user.email)
        .eq('delivery_date', deliveryDate)
        .neq('status', 'cancelled')
        .limit(1)
      if (orderCloseDatetime && new Date() > new Date(orderCloseDatetime)) {
        alert('Sorry, ordering closed for this delivery date.')
        setScreen('menu')
        return
      }
      if (existing?.length > 0) {
        alert("You've already placed your order for this delivery date.")
        await fetchOrderHistory()
        setScreen('menu')
        return
      }

      const orderDate = new Date().toISOString()
      const orderId = `${user.email}-${Date.now()}`
      const orders = []

      Object.entries(selectedEntrees).forEach(([itemId, qty]) => {
        const item = menuItems.entrees.find(e => e.id === itemId)
        if (item) {
          orders.push({
            order_id: orderId,
            customer_name: profileName || user.email,
            email: user.email,
            item_type: 'entree',
            item_name: item.name,
            quantity: qty,
            delivery_date: deliveryDate,
            delivery_time_slot: serializeWindows(deliveryTimeSlot),
            special_notes: specialNotes,
            delivery_notes: deliveryNotes,
            total_order_price: 0,
            status: 'pending',
            created_at: orderDate
          })
        }
      })

      Object.entries(selectedSalads).forEach(([itemId, qty]) => {
        const item = menuItems.salads.find(s => s.id === itemId)
        if (item) {
          orders.push({
            order_id: orderId,
            customer_name: profileName || user.email,
            email: user.email,
            item_type: 'salad',
            item_name: item.name,
            quantity: qty,
            delivery_date: deliveryDate,
            delivery_time_slot: serializeWindows(deliveryTimeSlot),
            special_notes: specialNotes,
            delivery_notes: deliveryNotes,
            total_order_price: 0,
            status: 'pending',
            created_at: orderDate
          })
        }
      })

      Object.entries(selectedAddOns).forEach(([itemId, qty]) => {
        const item = menuItems.addOns.find(a => a.id === itemId)
        if (item) {
          orders.push({
            order_id: orderId,
            customer_name: profileName || user.email,
            email: user.email,
            item_type: 'addon',
            item_name: item.name,
            quantity: qty,
            delivery_date: deliveryDate,
            delivery_time_slot: serializeWindows(deliveryTimeSlot),
            special_notes: specialNotes,
            delivery_notes: deliveryNotes,
            // price plus any jar deposit, so the emails and admin totals include it. A number; the old text value ("20.00") is refused by a whole-number column
            total_order_price: (item.price + (item.deposit || 0)) / 100,
            status: 'pending',
            created_at: orderDate
          })
        }
      })

      // The admin ordering for this customer: the server saves it as their order, marked as placed by the admin,
      // takes their discounts off, records the payment due and sends them the confirmation
      if (previewMode() === 'order') {
        const { data: { session } } = await supabase.auth.getSession()
        const res = await fetch('/.netlify/functions/admin-place-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
          body: JSON.stringify({ customer_email: user.email, rows: orders, pay_by: payBy === 'card' || payBy === 'cash' ? payBy : 'zelle' })
        })
        const result = await res.json().catch(() => ({}))
        if (!res.ok) { alert('Could not place the order: ' + (result.error || res.status)); return }
        alert(`✓ Order placed for ${profileName || user.email}${result.emailed ? '. They have been emailed the confirmation.' : '. The confirmation email did not send, so you may want to resend it from This Week.'}`)
        setSelectedEntrees({}); setSelectedSalads({}); setSelectedAddOns({}); setDeliveryTimeSlot([]); setSpecialNotes(''); setDeliveryNotes(''); setSurveyResponse('')
        await fetchOrderHistory()
        setScreen('history')
        return
      }

      let { error } = await supabase.from('Orders').insert(orders)
      // Until 20261108_delivery_notes.sql is run there is no delivery_notes column; fold it into the kitchen note
      if (error && /delivery_notes/.test(error.message || '')) {
        ;({ error } = await supabase.from('Orders').insert(orders.map(({ delivery_notes, ...o }) => ({ ...o, special_notes: [o.special_notes, delivery_notes && `Delivery: ${delivery_notes}`].filter(Boolean).join('\n') }))))
      }
      // While Orders.total_order_price is still a whole-number column, a price with cents
      // (like $12.50) is refused. Nothing was saved, so retry in whole dollars rather than
      // lose the order; 20261021_order_price_numeric.sql makes the column exact.
      if (error && /bigint/i.test(error.message || '')) {
        console.warn('Orders.total_order_price is a whole-number column; saving whole dollars:', error.message)
        ;({ error } = await supabase.from('Orders').insert(orders.map(o => ({ ...o, total_order_price: Math.round(Number(o.total_order_price)) }))))
      }

      if (error) {
        alert('Error confirming order: ' + error.message)
      } else {
        // Take the referral discount and credit off this order. The order stands either way; if
        // this fails (migration not run, or a hiccup) the admin can still adjust it by hand.
        const subtotalCents = Math.round(priceOrder({
          entreeCount: Object.values(selectedEntrees).reduce((sum, q) => sum + q, 0),
          saladCount: Object.values(selectedSalads).reduce((sum, q) => sum + q, 0),
          addOnsCost: menuItems.addOns.filter(a => selectedAddOns[a.id]).reduce((sum, a) => sum + ((a.price + (a.deposit || 0)) / 100) * selectedAddOns[a.id], 0),
          basePrice: pricing.basePrice,
          deliveryDate
        }).subtotal * 100)
        // The holiday package (2 entrées + 2 sides, $40 off) is the offer: no codes, loyalty or credit on top,
        // and none is used up on it
        const holidayPackage = holidayPackageApplies(deliveryDate, Object.values(selectedEntrees).reduce((sum, q) => sum + q, 0), Object.values(selectedSalads).reduce((sum, q) => sum + q, 0))
        const codesCents = holidayPackage ? 0 : pendingDiscount.newCents + pendingDiscount.creditCents + pendingDiscount.loyaltyCents
        if (!pricing.complimentary && codesCents > 0) {
          const { error: redeemError } = await supabase.rpc('redeem_discounts', { oid: orderId, subtotal_cents: subtotalCents })
          if (redeemError) console.error('Could not apply the referral discount:', redeemError)
        }
        // Remember how they like to pay (their own row)
        supabase.from('users').update({ pay_by: payBy }).eq('id', user.id).then(() => {})
        const coveredByCredit = !pricing.complimentary && messengerFee <= 0 && codesCents >= subtotalCents
        if (!pricing.complimentary && !coveredByCredit && (payBy === 'card' || payBy === 'bank')) {
          // Card or bank: Stripe takes it from here; the webhook confirms the order and sends the email
          const started = await startCheckout(orderId, payBy)
          if (started) return
          // Stripe couldn't start. The order is saved; they can pay from Order History.
          setPayNotice({ kind: 'pay', orderId })
        } else if (pricing.complimentary || coveredByCredit) {
          // On the house, or a gift credit covers the whole order: confirmed, nothing to pay
          sendConfirmationEmail(orderId)
          alert('✓ Order confirmed!')
        } else {
          // Zelle or cash: saved and awaiting payment; the email carries the details
          sendConfirmationEmail(orderId, 'zelle')
          setPayNotice({ kind: 'awaiting', orderId })
        }
        setSelectedEntrees({})
        setSelectedSalads({})
        setSelectedAddOns({})
        setDeliveryTimeSlot([])
        setSpecialNotes('')
        setDeliveryNotes('')
        setSurveyResponse('')
        await fetchOrderHistory()
        fetchPendingDiscount()
        setScreen('history')
      }
    } catch (err) {
      alert('Error confirming order: ' + err.message)
    }
  }

  const handleSurveySubmit = async () => {
    if (!surveyResponse.trim() || !survey) return
    setSurveyError('')
    try {
      // supabase-js returns failures instead of throwing them, so check, or a refused answer looks saved
      const { error } = await supabase.from('survey_responses').insert({
        survey_id: survey.id,
        user_email: user.email,
        response: surveyResponse
      })
      if (error) throw error
      setSurveySubmitted(true)
      setSurveyResponse('')
      setTimeout(() => setSurveySubmitted(false), 3000)
    } catch (err) {
      console.error('Error submitting survey:', err)
      setSurveyError("Sorry, we couldn't save your answer. Please try again.")
    }
  }

  // Once that delivery day has passed, the old menu (and an order for it) is old news:
  // point people at the next one, even if last week's menu was never taken offline
  const deliveryPassed = (() => {
    if (!deliveryDate) return false
    const [y, m, d] = String(deliveryDate).split('-').map(Number)
    return new Date() >= new Date(y, m - 1, d + 1)
  })()
  const betweenMenus = noLiveMenu || deliveryPassed
  const menuClosed = betweenMenus || (orderCloseDatetime && new Date() > new Date(orderCloseDatetime))
  // "You're all set" only for an order on a delivery that hasn't happened yet
  const placedOrder = betweenMenus ? undefined : orderHistory.find(o => o.delivery_date === deliveryDate && o.status !== 'cancelled')
  const menuEmpty = !menuItems.entrees?.length && !menuItems.salads?.length

  // Price lines and the total, shared by the order summary on the menu and the review screen
  const renderOrderTotals = () => {
    const totalEntrees = Object.values(selectedEntrees).reduce((sum, q) => sum + q, 0)
    const totalSalads = Object.values(selectedSalads).reduce((sum, q) => sum + q, 0)
    const chosenAddOns = menuItems.addOns?.filter(item => selectedAddOns[item.id]) || []
    const addOnsBase = chosenAddOns.reduce((sum, item) => sum + (item.price / 100) * selectedAddOns[item.id], 0)
    const depositCost = chosenAddOns.reduce((sum, item) => sum + ((item.deposit || 0) / 100) * selectedAddOns[item.id], 0)
    const foodOnly = priceOrder({ entreeCount: totalEntrees, saladCount: totalSalads, addOnsCost: addOnsBase + depositCost, basePrice: pricing.basePrice, deliveryDate })
    // Code discount first, then credit, neither past what the food costs
    const noCodes = foodOnly.holidayOff > 0 // the holiday package takes no codes or credit
    const codeOff = noCodes ? 0 : Math.min(pendingDiscount.newCents / 100, foodOnly.subtotal)
    const loyaltyOff = noCodes ? 0 : Math.min(pendingDiscount.loyaltyCents / 100, foodOnly.subtotal - codeOff)
    const creditOff = noCodes ? 0 : Math.min(pendingDiscount.creditCents / 100, foodOnly.subtotal - codeOff - loyaltyOff)
    const { extraEntrees, extraSalads, entreeUpcharge, saladUpcharge, listPrice, cashDiscount, holidayOff, tax, total: grandTotal } = priceOrder({ entreeCount: totalEntrees, saladCount: totalSalads, addOnsCost: addOnsBase + depositCost, messengerFee, discount: codeOff + loyaltyOff + creditOff, basePrice: pricing.basePrice, complimentary: pricing.complimentary, deliveryDate, payBy })

    return (
      <div>
        <p style={{ margin: '0 0 6px 0', fontSize: '13px', color: 'var(--a-muted)' }}>Base Package (3 entrées + 2 sides): ${listPrice.toFixed(2)}</p>
        {cashDiscount > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-green)' }}>Zelle or cash: −${cashDiscount.toFixed(2)}</p>
        )}
        {holidayOff > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-green)' }}>Holiday package ({HOLIDAY_ENTREES} entrées + {HOLIDAY_SALADS} sides): −${holidayOff.toFixed(2)}</p>
        )}
        {holidayOff > 0 && pendingDiscount.newCents + pendingDiscount.creditCents + pendingDiscount.loyaltyCents > 0 && (
          <p style={{ margin: '4px 0', fontSize: '12px', color: 'var(--a-muted)' }}>Codes and credit aren't used with the holiday package, and nothing is used up. They stay for your next order.</p>
        )}
        {holidayOff === 0 && isHolidayWeek(deliveryDate) && !pricing.complimentary && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-gold)' }}>Holiday week: choose exactly {HOLIDAY_ENTREES} entrées and {HOLIDAY_SALADS} sides to take ${HOLIDAY_PACKAGE_OFF} off.</p>
        )}
        {entreeUpcharge > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-muted)' }}>Extra Entrées ({extraEntrees}): ${entreeUpcharge.toFixed(2)} @ ${EXTRA_ENTREE_PRICE} each</p>
        )}
        {saladUpcharge > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-muted)' }}>Extra Sides ({extraSalads}): ${saladUpcharge.toFixed(2)} @ ${EXTRA_SALAD_PRICE} each</p>
        )}
        {addOnsBase > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-muted)' }}>Add-ons: ${addOnsBase.toFixed(2)}</p>
        )}
        {depositCost > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-muted)' }}>Jar deposit: ${depositCost.toFixed(2)}</p>
        )}
        {codeOff > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-green)' }}>Referral code: −${codeOff.toFixed(2)}</p>
        )}
        {loyaltyOff > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-green)' }}>Your code{pendingDiscount.loyaltyCode ? ` (${pendingDiscount.loyaltyCode})` : ''}: −${loyaltyOff.toFixed(2)}</p>
        )}
        {creditOff > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-green)' }}>Credit: −${creditOff.toFixed(2)}</p>
        )}
        {messengerFee > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-muted)' }}>Messenger delivery (estimate, at cost): ${messengerFee.toFixed(2)}</p>
        )}
        {tax > 0 && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-muted)' }}>{TAX_LABEL}: ${tax.toFixed(2)}</p>
        )}
        {pricing.complimentary && (
          <p style={{ margin: '4px 0', fontSize: '13px', color: 'var(--a-green)' }}>Complimentary: no charge for this order</p>
        )}
        <div style={{ paddingTop: '8px', borderTop: '2px solid var(--a-gold)' }}>
          <p style={{ margin: '0', fontSize: '16px', fontWeight: '700', color: 'var(--a-gold)' }}>Total: ${grandTotal.toFixed(2)}</p>
        </div>
      </div>
    )
  }

  // Orders saved with card payment that never finished: not confirmed until paid
  const awaitingOrders = orderHistory.filter(o => o.status !== 'cancelled' && payments[o.order_id]?.status === 'unpaid' && !payments[o.order_id]?.confirmed_without_payment_at)
  const PAY_HOW = import.meta.env.VITE_PAYMENT_INSTRUCTIONS || 'Zelle or cash'
  const awaitingBanner = awaitingOrders.length > 0 && !payNotice && (
    <div style={{ background: 'var(--a-warn-bg)', border: '1px solid var(--a-warn-border)', padding: '14px 18px', marginBottom: '20px', borderRadius: '8px' }}>
      <p style={{ margin: '0 0 10px 0', color: 'var(--a-warn-ink)', fontSize: '15px', lineHeight: 1.6 }}>
        <strong>Your order for {formatDeliveryDate(awaitingOrders[0].delivery_date)} isn’t confirmed yet.</strong>{' '}
        {payments[awaitingOrders[0].order_id]?.method === 'card'
          ? 'The card payment didn’t finish, so the kitchen hasn’t counted it. Pay now to confirm it, or pay by Zelle or cash instead.'
          : `It’s confirmed as soon as your payment${payments[awaitingOrders[0].order_id]?.amount_cents ? ` of $${(payments[awaitingOrders[0].order_id].amount_cents / 100).toFixed(2)} (tax included)` : ''} arrives: ${PAY_HOW}, with “${profileName || 'your name'}” in the memo so we can match it. Or pay by card now.`}
      </p>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button onClick={() => startCheckout(awaitingOrders[0].order_id, 'card')} disabled={paying} style={{ padding: '8px 14px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', fontFamily: 'inherit' }}>{payments[awaitingOrders[0].order_id]?.method === 'card' ? 'Pay now' : 'Pay by card instead'}</button>
        {payments[awaitingOrders[0].order_id]?.method === 'card' && <button onClick={() => switchToZelle(awaitingOrders[0].order_id)} style={{ padding: '8px 14px', background: 'none', color: 'var(--a-muted)', border: 'none', textDecoration: 'underline', cursor: 'pointer', fontSize: '13px', fontFamily: 'inherit' }}>I’ll pay by Zelle or cash</button>}
      </div>
    </div>
  )

  const deliveryBanner = (
    <div style={{ background: 'var(--a-surface)', border: '1px solid var(--a-border)', borderLeft: '4px solid var(--a-green)', padding: '14px 18px', marginBottom: '24px', display: 'flex', flexWrap: 'wrap', gap: '10px 40px' }}>
      <div>
        <p style={{ margin: '0 0 3px 0', fontSize: '11px', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--a-gold-ink)' }}>Delivery</p>
        <p style={{ margin: 0, fontSize: '16px', fontWeight: '600', color: 'var(--a-green)' }}>{formatDeliveryDate(deliveryDate)}</p>
      </div>
      {orderCloseDatetime && (
        <div>
          <p style={{ margin: '0 0 3px 0', fontSize: '11px', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--a-gold-ink)' }}>Orders close</p>
          <p style={{ margin: 0, fontSize: '16px', fontWeight: '600', color: 'var(--a-green)' }}>{formatCloseDatetime(orderCloseDatetime)}</p>
        </div>
      )}
    </div>
  )

  const page = (children, maxWidth = '900px') => (
    <div style={{ minHeight: '100vh', background: 'var(--a-cream)' }}>
      <GuestHeader screen={screen} onNavigate={setScreen} onLogout={onLogout} onAdmin={onAdmin} maxWidth={maxWidth} />
      <div style={{ padding: '24px 20px 20px' }}>
        <div style={{ maxWidth, margin: '0 auto' }}>
          {children}
        </div>
      </div>
    </div>
  )

  // An account we made for them (a gift): check allergies and tastes before anything else
  if (intakeProfile && screen === 'menu') {
    return page(<IntakePrompt user={user} profile={intakeProfile} onDone={() => { setIntakeProfile(null); checkNotificationPrefs() }} />)
  }

  // Shown once, before the menu; it records itself as asked when it appears
  if (prefsPrompt && screen === 'menu') {
    return page(
      <StayInTouchPrompt
        user={user}
        initialPhone={prefsPrompt.phone}
        initialSmsOptIn={prefsPrompt.smsOptIn}
        onDone={() => setPrefsPrompt(null)}
      />
    )
  }

  if (screen === 'settings') {
    return page(
      <>
        <ProfileDetails user={user} onSaved={setProfileName} />
        <div style={{ marginTop: '20px' }}>
          <NotificationSettings user={user} onClose={() => setScreen('menu')} />
        </div>
        <div style={{ marginTop: '20px' }}>
          <AwayDates user={user} />
        </div>
        <div style={{ marginTop: '20px' }}>
          <PasswordForm title="Password" intro="Choose a new password for signing in." />
        </div>
      </>
    )
  }

  if (screen === 'history') {
    return page(
        <>
          <h2 style={{ color: 'var(--a-green)', marginBottom: '20px' }}>Order History</h2>
          {payNotice && (
            <div style={{ background: payNotice.kind === 'paid' ? 'var(--a-good-bg)' : 'var(--a-warn-bg)', border: `1px solid ${payNotice.kind === 'paid' ? 'var(--a-border)' : 'var(--a-warn-border)'}`, padding: '16px 18px', marginBottom: '20px', borderRadius: '8px' }}>
              {payNotice.kind === 'paid' && paidConfirmed ? (
                <p style={{ margin: 0, color: 'var(--a-green)', fontSize: '15px', lineHeight: 1.6 }}><strong>Thank you.</strong> Your payment is in and your order is confirmed. A confirmation email is on its way.</p>
              ) : payNotice.kind === 'paid' ? (
                <p style={{ margin: 0, color: 'var(--a-green)', fontSize: '15px', lineHeight: 1.6 }}><strong>Thank you.</strong> Your card payment went through and we’re confirming it with Stripe now. This usually takes a few seconds; your order below will switch to Paid and the confirmation email will follow. Nothing more to do.</p>
              ) : payNotice.kind === 'awaiting' ? (
                <>
                  <p style={{ margin: '0 0 10px 0', color: 'var(--a-warn-ink)', fontSize: '15px', lineHeight: 1.6 }}><strong>Your order is saved. One step left to confirm it:</strong> send your payment by {PAY_HOW}, with “{profileName || 'your name'}” in the memo so we can match it to your order. We’ll confirm as soon as it arrives. The details are in your email too.</p>
                  <button onClick={() => startCheckout(payNotice.orderId, 'card')} disabled={paying} style={{ padding: '8px 14px', background: 'none', color: 'var(--a-green)', border: '1px solid var(--a-green)', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', fontFamily: 'inherit' }}>Pay by card instead</button>
                </>
              ) : (
                <>
                  <p style={{ margin: '0 0 10px 0', color: 'var(--a-warn-ink)', fontSize: '15px', lineHeight: 1.6 }}><strong>Your order is saved, but the card payment didn’t finish.</strong> Pay now to confirm it, or we can settle by Zelle or cash.</p>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button onClick={() => startCheckout(payNotice.orderId, 'card')} disabled={paying} style={{ padding: '8px 14px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', fontFamily: 'inherit' }}>Pay by card</button>
                    <button onClick={() => switchToZelle(payNotice.orderId)} style={{ padding: '8px 14px', background: 'none', color: 'var(--a-muted)', border: 'none', textDecoration: 'underline', cursor: 'pointer', fontSize: '13px', fontFamily: 'inherit' }}>I’ll pay by Zelle or cash</button>
                  </div>
                </>
              )}
            </div>
          )}
          {orderHistory.length === 0 ? (
            <p style={{ color: 'var(--a-muted)' }}>No orders yet</p>
          ) : (
            orderHistory.map(order => (
              <div key={order.order_id} style={{ background: 'var(--a-surface)', padding: '20px', borderRadius: '8px', marginBottom: '20px', border: '1px solid var(--a-border)', opacity: order.status === 'cancelled' ? 0.6 : 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '12px' }}>
                  <h3 style={{ color: 'var(--a-green)', margin: 0 }}>{formatDeliveryDate(order.delivery_date)}</h3>
                  <span style={{ fontSize: '11px', letterSpacing: '0.14em', textTransform: 'uppercase', color: order.status === 'cancelled' ? 'var(--a-bad-ink)' : 'var(--a-gold)', fontWeight: '600' }}>{awaitingOrders.some(a => a.order_id === order.order_id) ? 'Awaiting payment' : customerStatusLabel(order.status)}</span>
                </div>
                {order.items.map((item, idx) => (
                  <p key={idx} style={{ margin: '6px 0', color: 'var(--a-muted)', fontSize: '14px' }}>
                    {item.quantity}x {item.item_name}
                  </p>
                ))}
                {formatWindows(order.delivery_time_slot) && (
                  <p style={{ margin: '12px 0 0 0', color: 'var(--a-muted)', fontSize: '14px' }}><strong>Delivery windows:</strong> {formatWindows(order.delivery_time_slot)}</p>
                )}
                {order.status !== 'cancelled' && !pricing.complimentary && (() => {
                  const pay = payments[order.order_id]
                  const label = !pay ? null
                    : pay.status === 'paid' ? `Paid${pay.method === 'card' ? ' by card' : pay.method === 'bank' ? ' by bank transfer' : ''}`
                    : pay.status === 'processing' ? 'Bank transfer on its way'
                    : pay.status === 'free' ? 'Complimentary'
                    : pay.confirmed_without_payment_at ? `Confirmed · payment due${pay.amount_cents ? ` ($${(pay.amount_cents / 100).toFixed(2)})` : ''}`
                    : pay.method ? 'Not confirmed until paid' : null
                  // Confirmed before payment: always offer card, even after delivery. Otherwise only an unfinished card or bank checkout.
                  const owed = pay && pay.status === 'unpaid' && (!!pay.confirmed_without_payment_at || ((pay.method === 'card' || pay.method === 'bank') && order.status !== 'delivered'))
                  return (
                    <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      {label && <span style={{ fontSize: '12px', fontWeight: '600', padding: '3px 9px', background: pay.status === 'paid' || pay.status === 'free' ? 'var(--a-good-bg)' : 'var(--a-warn-bg)', color: pay.status === 'paid' || pay.status === 'free' ? 'var(--a-green)' : 'var(--a-warn-ink)' }}>{label}</span>}
                      {owed && <button onClick={() => startCheckout(order.order_id, pay.method === 'bank' ? 'bank' : 'card')} disabled={paying} style={{ padding: '6px 12px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '600', fontFamily: 'inherit' }}>Pay now</button>}
                    </div>
                  )
                })()}
                {reheatGuideOpen(order, payments[order.order_id]) && (
                  <button
                    onClick={() => { setReheatDate(order.delivery_date); setScreen('reheat') }}
                    style={{ marginTop: '12px', padding: '8px 16px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '13px' }}
                  >
                    View Reheat Guide
                  </button>
                )}
              </div>
            ))
          )}
        </>
    )
  }

  if (screen === 'reheat') {
    return page(<ReheatInstructions user={user} deliveryDate={reheatDate} onClose={() => setScreen('history')} embedded />, '700px')
  }

  if (screen === 'review') {
    return page(
        <>
          <h1 style={{ color: 'var(--a-green)', marginTop: '0' }}>Review Your Order</h1>

          <div style={{ background: 'var(--a-surface)', padding: '20px', borderRadius: '8px', border: '1px solid var(--a-border)', marginBottom: '20px' }}>
            <h3 style={{ color: 'var(--a-green)', marginTop: '0' }}>Entrées</h3>
            {Object.entries(selectedEntrees).map(([itemId, qty]) => {
              const item = menuItems.entrees.find(e => e.id === itemId)
              return item ? (
                <p key={itemId} style={{ margin: '8px 0', color: 'var(--a-muted)' }}>
                  {qty}x {item.name}
                </p>
              ) : null
            })}

            <h3 style={{ color: 'var(--a-green)', marginTop: '16px' }}>Sides</h3>
            {Object.entries(selectedSalads).map(([itemId, qty]) => {
              const item = menuItems.salads.find(s => s.id === itemId)
              return item ? (
                <p key={itemId} style={{ margin: '8px 0', color: 'var(--a-muted)' }}>
                  {qty}x {item.name}
                </p>
              ) : null
            })}

            {Object.keys(selectedAddOns).length > 0 && (
              <>
                <h3 style={{ color: 'var(--a-green)', marginTop: '16px' }}>Add-ons</h3>
                {Object.entries(selectedAddOns).map(([itemId, qty]) => {
                  const item = menuItems.addOns.find(a => a.id === itemId)
                  return item ? (
                    <p key={itemId} style={{ margin: '8px 0', color: 'var(--a-muted)' }}>
                      {qty}x {item.name} — ${(((item.price + (item.deposit || 0)) / 100) * qty).toFixed(2)}{item.deposit > 0 && ` (includes $${((item.deposit / 100) * qty).toFixed(2)} jar deposit)`}
                    </p>
                  ) : null
                })}
              </>
            )}

            <p style={{ color: 'var(--a-muted)', margin: '16px 0 8px 0' }}>
              <strong>Preferred Delivery Windows:</strong> {formatWindows(deliveryTimeSlot)}
            </p>
            {specialNotes && (
              <p style={{ color: 'var(--a-muted)', margin: '8px 0' }}>
                <strong>For the kitchen:</strong> {specialNotes}
              </p>
            )}
            {deliveryNotes && (
              <p style={{ color: 'var(--a-muted)', margin: '8px 0' }}>
                <strong>Delivery notes:</strong> {deliveryNotes}
              </p>
            )}
          </div>

          {!pricing.complimentary && (
            <div style={{ background: 'var(--a-surface)', padding: '20px', borderRadius: '8px', border: '1px solid var(--a-border)', marginBottom: '20px' }}>
              <h3 style={{ color: 'var(--a-green)', marginTop: '0', marginBottom: '4px' }}>How would you like to pay?</h3>
              <p style={{ margin: '0 0 14px 0', fontSize: '13px', color: 'var(--a-muted)' }}>The base package is ${pricing.basePrice + CARD_SURCHARGE}{taxRateFor(deliveryDate) > 0 ? ' plus sales tax' : ''}. Pay by Zelle or cash and ${CARD_SURCHARGE} comes off.</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                {[
                  ['card', 'Card', `$${pricing.basePrice + CARD_SURCHARGE}`, 'Apple Pay, Google Pay or any card'],
                  ['zelle', 'Zelle or cash', `$${pricing.basePrice}`, `$${CARD_SURCHARGE} off · confirmed once your payment lands`]
                ].map(([key, label, amount, note]) => {
                  const on = payBy === key
                  return (
                    <button key={key} type="button" onClick={() => setPayBy(key)} aria-pressed={on}
                      style={{ textAlign: 'left', padding: '12px 14px', background: on ? 'var(--a-green)' : 'var(--a-surface)', color: on ? 'var(--a-cream)' : 'var(--a-ink)', border: `2px solid ${on ? 'var(--a-green)' : 'var(--a-border)'}`, borderRadius: '8px', cursor: 'pointer', fontFamily: 'inherit' }}>
                      <span style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontWeight: '700', fontSize: '14px' }}><span>{label}</span><span>{amount}</span></span>
                      <span style={{ display: 'block', marginTop: '4px', fontSize: '12px', opacity: 0.85 }}>{note}</span>
                    </button>
                  )
                })}
              </div>
              <p style={{ margin: '12px 0 0 0', fontSize: '12px', color: 'var(--a-muted)' }}>
                {payBy === 'zelle' ? 'Your order is saved now and confirmed as soon as your Zelle or cash payment arrives. Payment details are on the next screen and in your email. The kitchen only cooks confirmed orders.' : 'You’ll finish the payment securely on the next screen. Your order isn’t confirmed, and the kitchen won’t cook it, until the payment goes through.'}
              </p>
            </div>
          )}

          <div style={{ background: 'var(--a-cream)', padding: '20px', borderRadius: '8px', marginBottom: '20px', border: '1px solid var(--a-border)' }}>
            <h3 style={{ color: 'var(--a-green)', marginTop: '0', marginBottom: '16px' }}>Order Total</h3>
            {CHECKOUT_CODES && (!pendingDiscount.hasCode || checkoutCodeNote) && (
              <div style={{ margin: '0 0 16px' }}>
                {!pendingDiscount.hasCode && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      value={checkoutCode}
                      onChange={(e) => { setCheckoutCode(e.target.value); setCheckoutCodeNote(null) }}
                      placeholder="Have a code?"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      style={{ flex: 1, minWidth: 0, padding: '10px 12px', border: '1px solid var(--a-border)', borderRadius: '6px', fontSize: '14px', textTransform: 'uppercase', boxSizing: 'border-box' }}
                    />
                    <button
                      type="button"
                      onClick={applyCheckoutCode}
                      disabled={applyingCode || !normalizeCode(checkoutCode)}
                      style={{ padding: '10px 18px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: applyingCode ? 'wait' : 'pointer', fontSize: '14px', fontWeight: '600', opacity: applyingCode || !normalizeCode(checkoutCode) ? 0.6 : 1 }}
                    >
                      {applyingCode ? 'Checking...' : 'Apply'}
                    </button>
                  </div>
                )}
                {checkoutCodeNote && (
                  <p style={{ margin: '8px 0 0', fontSize: '13px', color: checkoutCodeNote.ok ? 'var(--a-green)' : 'var(--a-bad-ink)' }}>{checkoutCodeNote.text}</p>
                )}
              </div>
            )}
            {renderOrderTotals()}
          </div>

          <div style={{ display: 'flex', gap: '12px' }}>
            <button
              onClick={() => setScreen('menu')}
              style={{ flex: 1, padding: '12px', background: 'var(--a-gold)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '14px', fontWeight: '600' }}
            >
              Back
            </button>
            <button
              onClick={handleConfirmOrder}
              disabled={paying}
              style={{ flex: 1, padding: '12px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: paying ? 'wait' : 'pointer', fontSize: '14px', fontWeight: '600', opacity: paying ? 0.7 : 1 }}
            >
              {paying ? 'Opening payment…' : (!pricing.complimentary && (payBy === 'card' || payBy === 'bank')) ? 'Confirm & Pay' : 'Confirm Order'}
            </button>
          </div>
        </>,
      '700px'
    )
  }

  return page(
      <>
        {loading && <p>Loading menu...</p>}
        {error && <p style={{ color: 'var(--a-bad-ink)', padding: '12px', background: 'var(--a-bad-bg)', borderRadius: '6px', marginBottom: '20px' }}>{error}</p>}

        {!loading && !error && placedOrder && (
          <>
            {awaitingBanner}
            {deliveryBanner}
            <div style={{ background: 'var(--a-surface)', padding: '32px', border: '1px solid var(--a-border)', marginBottom: '20px' }}>
              <p style={{ margin: '0 0 6px 0', fontSize: '11px', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--a-gold)', fontWeight: '600' }}>{awaitingOrders.some(a => a.order_id === placedOrder.order_id) ? 'Awaiting payment' : 'Order placed'}</p>
              <h2 style={{ color: 'var(--a-green)', margin: '0 0 16px 0' }}>{awaitingOrders.some(a => a.order_id === placedOrder.order_id) ? 'Saved, and confirmed once you pay' : "You're all set for this week"}</h2>
              {placedOrder.items.map((item, idx) => (
                <p key={idx} style={{ margin: '6px 0', color: 'var(--a-muted)', fontSize: '14px' }}>{item.quantity}x {item.item_name}</p>
              ))}
              <p style={{ margin: '16px 0 0 0', color: 'var(--a-muted)', fontSize: '14px' }}><strong>Delivery windows:</strong> {formatWindows(placedOrder.delivery_time_slot)}</p>
              <p style={{ margin: '24px 0 0 0', color: 'var(--a-faint)', fontSize: '13px', lineHeight: '1.6' }}>Orders are locked once placed. Need to make a change? Send us a message and we'll cancel it so you can reorder.</p>
            </div>
          </>
        )}

        {!loading && !error && !placedOrder && menuClosed && (
          <div style={{ background: 'var(--a-surface)', padding: '56px 40px', border: '1px solid var(--a-border)', textAlign: 'center' }}>
            <p style={{ margin: '0 0 12px 0', fontSize: '11px', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--a-gold)', fontWeight: '600' }}>{betweenMenus ? 'Coming soon' : 'Ordering closed'}</p>
            <h2 style={{ color: 'var(--a-green)', margin: '0 0 16px 0', fontSize: '26px' }}>{betweenMenus ? "Next week's menu is on its way" : "This week's menu is closed"}</h2>
            <p style={{ color: 'var(--a-muted)', margin: '0 auto 32px', maxWidth: '460px', lineHeight: '1.7', fontSize: '15px' }}>
              {betweenMenus
                ? "We're putting the finishing touches on it. Stay tuned."
                : `Ordering for ${formatDeliveryDate(deliveryDate)} closed ${formatCloseDatetime(orderCloseDatetime)}. Need to squeeze one in? Message us and we'll see what we can do.`}
            </p>
            <a
              href={INSTAGRAM_DM_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: 'inline-block', padding: '14px 28px', background: 'var(--a-green)', color: 'var(--a-cream)', textDecoration: 'none', fontSize: '14px', fontWeight: '600', letterSpacing: '0.04em' }}
            >
              Message @dinnerwithcharles on Instagram
            </a>
          </div>
        )}

        {!loading && !error && !placedOrder && !menuClosed && menuEmpty && (
          <div style={{ background: 'var(--a-surface)', padding: '56px 40px', border: '1px solid var(--a-border)', textAlign: 'center' }}>
            <h2 style={{ color: 'var(--a-green)', margin: 0, fontSize: '26px' }}>Menu coming soon.</h2>
          </div>
        )}

        {!loading && !error && !placedOrder && !menuClosed && !menuEmpty && (
          <>
            <div style={{ margin: '0 0 20px 0' }}>
              <h1 style={{ margin: 0, fontSize: '32px', fontWeight: '700', color: 'var(--a-green)', fontFamily: "Georgia, 'Times New Roman', Times, serif" }}>Weekly Kitchen</h1>
              <p style={{ margin: '4px 0 0 0', fontSize: '15px', fontStyle: 'italic', color: 'var(--a-muted)', fontFamily: "Georgia, 'Times New Roman', Times, serif" }}>from our kitchen to your table</p>
            </div>

            {awaitingBanner}
            {deliveryBanner}

            {menuItems.intro?.map((text, idx) => (
              <p key={idx} style={{ color: 'var(--a-ink-2)', fontSize: '15px', lineHeight: '1.7', margin: '0 0 16px 0', whiteSpace: 'pre-line' }}>{text}</p>
            ))}

            <button
              onClick={async () => {
                setDownloadingMenu(true)
                try {
                  await downloadPdf('/.netlify/functions/menu-pdf', `Weekly Kitchen Menu - week of ${deliveryDate}.pdf`)
                } catch (err) {
                  alert("Sorry, we couldn't build the menu PDF. Please try again in a moment.\n\n(" + err.message + ")")
                }
                setDownloadingMenu(false)
              }}
              disabled={downloadingMenu}
              style={{ margin: '0 0 24px 0', padding: '8px 14px', background: 'transparent', color: 'var(--a-green)', border: '1px solid var(--a-green)', cursor: downloadingMenu ? 'wait' : 'pointer', fontSize: '12px', fontWeight: '600', letterSpacing: '0.06em', fontFamily: 'inherit' }}
            >
              {downloadingMenu ? 'Preparing PDF…' : 'Download menu PDF'}
            </button>

            {survey?.question && (
              <div style={{ background: 'var(--a-surface)', padding: '20px', marginBottom: '20px', border: '1px solid var(--a-border)' }}>
                <p style={{ margin: '0 0 12px 0', fontSize: '14px', fontWeight: '600', color: 'var(--a-green)' }}>Quick Feedback</p>
                <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: 'var(--a-muted)' }}>{survey.question}</p>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    value={surveyResponse}
                    onChange={(e) => setSurveyResponse(e.target.value)}
                    placeholder="Your response..."
                    style={{ flex: 1, padding: '8px 12px', border: '1px solid var(--a-border)', fontSize: '13px' }}
                  />
                  <button
                    onClick={handleSurveySubmit}
                    disabled={!surveyResponse.trim()}
                    style={{ padding: '8px 16px', background: 'var(--a-gold)', color: 'var(--a-cream)', border: 'none', cursor: 'pointer', fontSize: '13px', fontWeight: '600' }}
                  >
                    Send
                  </button>
                </div>
                {surveyError && (
                  <p style={{ margin: '12px 0 0 0', fontSize: '13px', color: 'var(--a-bad-ink)' }}>{surveyError}</p>
                )}
                {surveySubmitted && (
                  <p style={{ margin: '12px 0 0 0', fontSize: '13px', color: 'var(--a-green)', fontWeight: '500' }}>✓ Thanks for your feedback!</p>
                )}
              </div>
            )}

            {/* Fallback guidance for a sheet without section rows */}
            {!menuItems.sections?.some(s => s.note) && (
              <p style={{ color: 'var(--a-muted)', marginBottom: '20px' }}>Pick 3 entrées + 2 sides. Add-ons are optional.</p>
            )}

            {menuItems.sections?.map((section, sectionIdx) => {
              const selected = { entree: selectedEntrees, salad: selectedSalads, addon: selectedAddOns }[section.type] || {}
              return (
                <div key={sectionIdx} style={{ background: 'var(--a-surface)', padding: '24px', marginBottom: '20px', border: '1px solid var(--a-border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', paddingBottom: '10px', borderBottom: '2px solid var(--a-green)' }}>
                    <h2 style={{ color: 'var(--a-green)', margin: 0, fontSize: '24px', fontWeight: '700', fontFamily: "Georgia, 'Times New Roman', Times, serif" }}>{section.title}</h2>
                    {section.note && (
                      section.type === 'addon'
                        ? <span style={{ fontSize: '13px', fontStyle: 'italic', color: 'var(--a-muted)', fontFamily: "Georgia, 'Times New Roman', Times, serif" }}>{section.note}</span>
                        : <span style={{ fontSize: '11px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--a-cream)', background: 'var(--a-green)', padding: '5px 10px', fontFamily: "'Courier New', Courier, monospace" }}>{section.note}</span>
                    )}
                  </div>
                  {section.items.map((item, itemIdx) => (
                    <div key={item.id} style={{ padding: '18px 0', borderTop: itemIdx === 0 ? 'none' : '1px dashed var(--a-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px' }}>
                      <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start', minWidth: 0 }}>
                        {section.type !== 'addon' && (
                          <span style={{ flex: '0 0 auto', width: '30px', height: '30px', border: '1px solid var(--a-border)', color: 'var(--a-quiet)', fontSize: '11px', fontFamily: "'Courier New', Courier, monospace", display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', marginTop: '1px' }}>
                            {String(itemIdx + 1).padStart(2, '0')}
                          </span>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <p style={{ margin: '0', fontSize: '18px', fontWeight: '700', fontStyle: 'italic', color: 'var(--a-green)', lineHeight: 1.3, fontFamily: "Georgia, 'Times New Roman', Times, serif" }}>
                            {item.name}{section.type === 'addon' && <span style={{ color: 'var(--a-gold-ink)', fontStyle: 'normal', marginLeft: '10px' }}>${(item.price / 100).toFixed(0)}</span>}
                          </p>
                          {item.sides && <p style={{ margin: '5px 0 0 0', fontSize: '11px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--a-quiet)', fontFamily: "'Courier New', Courier, monospace" }}>{item.sides}</p>}
                          {section.type === 'addon' && item.note && <p style={{ margin: '5px 0 0 0', fontSize: '11px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--a-gold-ink)', fontFamily: "'Courier New', Courier, monospace" }}>{item.note}</p>}
                          {item.description && <p style={{ margin: '8px 0 0 0', fontSize: '14px', lineHeight: 1.6, color: 'var(--a-ink-2)' }}>{item.description}</p>}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        {selected[item.id] && (
                          <button
                            onClick={() => handleRemoveFromCart(item.id, section.type)}
                            style={{ width: '32px', height: '32px', background: 'var(--a-gold)', color: 'var(--a-cream)', border: 'none', cursor: 'pointer', fontSize: '16px', fontFamily: 'inherit' }}
                          >
                            −
                          </button>
                        )}
                        {selected[item.id] && <span style={{ fontWeight: '600', minWidth: '20px', textAlign: 'center' }}>{selected[item.id]}</span>}
                        <button
                          onClick={() => handleAddToCart(item.id, section.type)}
                          style={{ width: '32px', height: '32px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', cursor: 'pointer', fontSize: '16px', fontFamily: 'inherit' }}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )
            })}

            <div style={{ background: 'var(--a-surface)', padding: '20px', borderRadius: '8px', marginBottom: '20px', border: '1px solid var(--a-border)' }}>
              <h3 style={{ color: 'var(--a-green)', marginTop: '0', marginBottom: '12px' }}>Please select delivery windows that work for your family *</h3>
              {TIME_SLOTS.map(slot => (
                <label key={slot} style={{ display: 'block', marginBottom: '10px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={deliveryTimeSlot.includes(slot)}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setDeliveryTimeSlot([...deliveryTimeSlot, slot])
                      } else {
                        setDeliveryTimeSlot(deliveryTimeSlot.filter(t => t !== slot))
                      }
                    }}
                    style={{ marginRight: '10px', cursor: 'pointer' }}
                  />
                  {slot}
                </label>
              ))}
            </div>

            <div style={{ background: 'var(--a-surface)', padding: '20px', borderRadius: '8px', marginBottom: '20px', border: '1px solid var(--a-border)' }}>
              <h3 style={{ color: 'var(--a-green)', marginTop: '0', marginBottom: '4px' }}>Special notes for the kitchen</h3>
              <p style={{ margin: '0 0 10px 0', fontSize: '13px', color: 'var(--a-muted)', lineHeight: 1.5 }}>Anything the kitchen should know for this week's cooking.</p>
              <textarea
                value={specialNotes}
                onChange={(e) => setSpecialNotes(e.target.value)}
                placeholder="e.g. No cilantro on the salmon this week"
                style={{ width: '100%', padding: '10px', border: '1px solid var(--a-border)', minHeight: '70px', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: '14px' }}
              />
              <h3 style={{ color: 'var(--a-green)', margin: '18px 0 4px 0' }}>Special notes for delivery</h3>
              <p style={{ margin: '0 0 10px 0', fontSize: '13px', color: 'var(--a-muted)', lineHeight: 1.5 }}>Anything that helps us get it to your door this week: a different address, the doorman, a buzzer, or any other request.</p>
              <textarea
                value={deliveryNotes}
                onChange={(e) => setDeliveryNotes(e.target.value)}
                placeholder="e.g. Leave with the doorman after 10"
                style={{ width: '100%', padding: '10px', border: '1px solid var(--a-border)', minHeight: '60px', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: '14px' }}
              />
            </div>

            <div style={{ background: 'var(--a-cream)', padding: '20px', borderRadius: '8px', marginBottom: '20px', border: '1px solid var(--a-border)' }}>
              <h3 style={{ color: 'var(--a-green)', marginTop: '0', marginBottom: '16px' }}>Order Summary</h3>
              {renderOrderTotals()}
            </div>

            {awayRanges !== null && deliveryDate && (() => {
              const covering = awayRanges.filter(r => isAwayOn([r], deliveryDate))
              const longer = covering.find(r => r.starts_on !== r.ends_on)
              return (
                <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: 'var(--a-muted)', lineHeight: 1.6 }}>
                  {longer
                    ? <>✓ You've told us you're away {formatRange(longer)}, so we'll plan around you. Plans changed? Update your dates in Settings.</>
                    : covering.length
                      ? <>✓ Noted, thank you. That helps us plan. Changed your mind? <button type="button" onClick={toggleSkipWeek} disabled={skipBusy} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--a-green)', textDecoration: 'underline', cursor: 'pointer', fontSize: '13px', fontFamily: 'inherit' }}>The menu is still open.</button></>
                      : <>Not ordering this week? <button type="button" onClick={toggleSkipWeek} disabled={skipBusy} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--a-green)', textDecoration: 'underline', cursor: 'pointer', fontSize: '13px', fontFamily: 'inherit' }}>Let us know</button>, so we can plan the kitchen and keep your favorites in rotation for when you're back. Away longer? Add your dates in Settings.</>}
                </p>
              )
            })()}
            <button
              onClick={handleCheckout}
              style={{ width: '100%', padding: '16px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: '600' }}
            >
              Review & Checkout
            </button>
          </>
        )}
      </>
  )
}
