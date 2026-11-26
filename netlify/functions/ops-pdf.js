import { createClient } from '@supabase/supabase-js'
import { isAdminEmail } from '../../src/lib/admins.js'
import { fetchSheetDishInfo } from '../../src/lib/sheetMenu.js'
import { makePackingList, makeChefReference, makeOrderGrid } from '../pdf/ops.js'
import { json, pdfResponse } from '../pdf/toolkit.js'

// Admin only. GET /.netlify/functions/ops-pdf?date=YYYY-MM-DD&doc=packing|chef|grid|info
//   &family=a@x.com,b@x.com   Andrea and her parents: no packing page, not counted for the chef (shown as :) instead), dots on the order grid
//   &rob=c@x.com              only adds a "Rob delivers" note to that family's packing page; they are a normal customer otherwise
// doc=info returns who ordered and which dishes still have a guessed container list, as JSON.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_KEY

const emailList = (value) => new Set((value || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean))
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const shortDate = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

const slots = (raw) => {
  try { return [].concat(JSON.parse(raw)).filter(Boolean).join(', ') } catch { return raw || '' }
}

export default async (req) => {
  if (req.method !== 'GET') return json(405, { error: 'Method not allowed' })
  const url = new URL(req.url)
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return json(401, { error: 'Not signed in' })
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } })
  const { data: { user } = {}, error: authError } = await supabase.auth.getUser(token)
  if (authError || !user) return json(401, { error: 'Invalid session' })
  if (!isAdminEmail(user.email)) return json(403, { error: 'Admin only' })

  const date = url.searchParams.get('date') || ''
  const doc = url.searchParams.get('doc')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(400, { error: 'Pick a delivery date' })
  if (!['packing', 'chef', 'grid', 'info'].includes(doc)) return json(400, { error: 'Unknown document' })
  const family = emailList(url.searchParams.get('family'))
  const rob = emailList(url.searchParams.get('rob'))

  const { data: allOrders, error: ordersError } = await supabase.from('Orders').select('*').eq('delivery_date', date).neq('status', 'cancelled')
  if (ordersError) return json(502, { error: 'Could not read the orders: ' + ordersError.message })
  // A card checkout that was never finished isn't a confirmed order, so the kitchen doesn't cook for it
  const { data: payRows } = await supabase.from('order_payments').select('order_id, status, method').in('order_id', [...new Set((allOrders || []).map(r => r.order_id))])
  const unconfirmed = new Set((payRows || []).filter(p => p.status === 'unpaid' && (p.method === 'card' || p.method === 'bank')).map(p => p.order_id))
  const orders = (allOrders || []).filter(r => !unconfirmed.has(r.order_id))
  if (!orders?.length) return json(409, { error: `There are no orders for ${shortDate(date)}` })

  let info
  try { info = await fetchSheetDishInfo() } catch (err) { return json(502, { error: 'Could not read the menu sheet: ' + err.message }) }
  const dishInfo = (row) => info[String(row.item_name).toLowerCase()] || {
    type: row.item_type, name: row.item_name, sides: [], description: '', containers: [row.item_name], guessed: true, index: 9999
  }

  const byCustomer = new Map()
  for (const row of orders) {
    const key = String(row.email || row.customer_name).toLowerCase()
    if (!byCustomer.has(key)) byCustomer.set(key, { email: key, name: row.customer_name || row.email, rows: [] })
    byCustomer.get(key).rows.push(row)
  }
  const customers = [...byCustomer.values()].sort((a, b) => a.name.localeCompare(b.name))

  if (doc === 'info') {
    const guessed = [...new Set(orders.map(row => dishInfo(row)).filter(d => d.guessed).map(d => d.name))]
    return json(200, { customers: customers.map(({ email, name }) => ({ email, name })), guessed })
  }

  const weekLabel = `Delivery ${shortDate(date)}`

  if (doc === 'packing') {
    const packed = customers.filter(c => !family.has(c.email))
    if (!packed.length) return json(409, { error: 'Everyone who ordered is marked as Andrea / parents, so there is nothing to pack' })
    const emails = packed.map(c => c.email)
    const { data: profiles } = await supabase.from('users').select('email, delivery_address, apartment, allergies, health_restrictions, preference_restrictions').in('email', emails)
    const profileOf = Object.fromEntries((profiles || []).map(p => [String(p.email).toLowerCase(), p]))

    const clients = packed.map(customer => {
      const groups = { entree: [], salad: [], addon: [] }
      for (const row of customer.rows) {
        const dish = dishInfo(row)
        const qty = Math.max(1, Number(row.quantity) || 1)
        for (let n = 1; n <= qty; n++) {
          groups[row.item_type]?.push({ name: qty > 1 ? `${row.item_name} (${n} of ${qty})` : row.item_name, components: dish.containers })
        }
      }
      const first = customer.rows[0]
      const requests = [...new Set(customer.rows.map(r => (r.special_notes || '').trim()).filter(Boolean))]
        .flatMap(note => note.split(/\r?\n/).map(line => line.trim()).filter(Boolean))
      // Standing notes from the profile come first, then this order's requests
      const profile = profileOf[customer.email] || {}
      const notes = [
        ...(profile.allergies?.trim() ? [`ALLERGIES: ${profile.allergies.trim()}`] : []),
        ...(profile.health_restrictions?.trim() ? [`Health: ${profile.health_restrictions.trim()}`] : []),
        ...(profile.preference_restrictions?.trim() ? [`Preferences: ${profile.preference_restrictions.trim()}`] : []),
        ...requests
      ]
      return {
        name: customer.name,
        address: [profile.delivery_address, profile.apartment && `Apt ${profile.apartment}`].filter(Boolean).join(', '),
        delivery: [slots(first.delivery_time_slot), rob.has(customer.email) ? 'Rob delivers' : '', ...new Set(customer.rows.map(r => (r.delivery_notes || '').trim()).filter(Boolean))].filter(Boolean).join(' · '),
        entrees: groups.entree,
        salads: groups.salad,
        addons: groups.addon,
        notes
      }
    })
    const file = await makePackingList(clients, weekLabel)
    return pdfResponse(file, `Packing List - ${date}.pdf`)
  }

  if (doc === 'grid') {
    // Every dish on that week's menu gets a row, ordered or not; plus any add-on someone ordered
    const ordered = new Map(orders.map(row => [dishInfo(row).name, dishInfo(row)]))
    const onMenu = Object.values(info).filter(d => d.weekOf === date && (d.type !== 'addon' || ordered.has(d.name)))
    const dishes = (onMenu.length ? onMenu : [...ordered.values()])
    const order = { entree: 0, salad: 1, addon: 2 }
    dishes.sort((a, b) => (order[a.type] - order[b.type]) || (a.index - b.index))
    // Dishes that were ordered but are no longer on the sheet's menu still get a row
    for (const dish of ordered.values()) if (!dishes.some(d => d.name === dish.name)) dishes.push(dish)
    const sections = { entree: 'ENTRÉES', salad: 'SIDES', addon: 'ADD-ONS' }

    const firstNames = customers.map(cust => String(cust.name).trim().split(/\s+/)[0])
    const gridCustomers = customers.map((cust, i) => {
      // Two customers with the same first name get a last initial
      const last = String(cust.name).trim().split(/\s+/).slice(1).join(' ')
      const label = firstNames.filter(n => n === firstNames[i]).length > 1 && last ? `${firstNames[i]} ${last[0]}.` : firstNames[i]
      const values = dishes.map(dish => cust.rows.filter(row => dishInfo(row).name === dish.name).reduce((n, row) => n + Math.max(1, Number(row.quantity) || 1), 0))
      return { name: label, values, dots: family.has(cust.email) }
    })
    const file = await makeOrderGrid({ weekLabel: `${weekLabel} Order Grid`, dishes: dishes.map(d => ({ section: sections[d.type] || 'OTHER', name: d.name })), customers: gridCustomers })
    return pdfResponse(file, `Order Grid - ${date}.pdf`)
  }

  // Kitchen notes for the chef: allergies, restrictions and requests from everyone who ordered
  const { data: noteProfiles } = await supabase.from('users').select('email, allergies, health_restrictions, preference_restrictions').in('email', customers.map(c => c.email))
  const noteProfileOf = Object.fromEntries((noteProfiles || []).map(p => [String(p.email).toLowerCase(), p]))
  const kitchenNotes = customers.map(customer => {
    const p = noteProfileOf[customer.email] || {}
    const requests = [...new Set(customer.rows.map(r => (r.special_notes || '').trim()).filter(Boolean))]
      .flatMap(note => note.split(/\r?\n/).map(line => line.trim()).filter(Boolean))
    return { name: customer.name, allergies: (p.allergies || '').trim(), health: (p.health_restrictions || '').trim(), preferences: (p.preference_restrictions || '').trim(), requests }
  }).filter(n => n.allergies || n.health || n.preferences || n.requests.length)

  // Chef reference: count real customer orders per dish
  const dishes = new Map()
  for (const customer of customers) {
    for (const row of customer.rows) {
      const dish = dishInfo(row)
      const entry = dishes.get(dish.name) || { dish, type: row.item_type, qty: 0, parentsWant: false }
      const qty = Math.max(1, Number(row.quantity) || 1)
      if (family.has(customer.email)) entry.parentsWant = true
      else entry.qty += qty
      dishes.set(dish.name, entry)
    }
  }
  const ofType = (type) => [...dishes.values()]
    .filter(entry => entry.type === type)
    .sort((a, b) => a.dish.index - b.dish.index)
    .map(({ dish, qty, parentsWant }) => ({
      name: dish.name,
      components: dish.sides,
      description: dish.description,
      packaging: `Per order: ${plural(dish.containers.length, 'container')}. ${dish.containers.join(', ')}.`,
      qty,
      parentsWant
    }))
  const file = await makeChefReference({ weekLabel: `${weekLabel} — Chef Reference`, entrees: ofType('entree'), salads: ofType('salad'), addons: ofType('addon'), notes: kitchenNotes })
  return pdfResponse(file, `Chef Reference - ${date}.pdf`)
}
