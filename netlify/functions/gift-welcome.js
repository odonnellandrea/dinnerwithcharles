import { Resend } from 'resend'
import { createClient } from '@supabase/supabase-js'
import { isAdminEmail } from '../../src/lib/admins.js'
import { CARD_PRICE } from '../../src/lib/pricing.js'
import { giftWelcomeEmail } from '../emails/templates.js'

// POST /.netlify/functions/gift-welcome  { id }  with the admin's Supabase token.
// Turns a paid gift into the recipient's account in one go: creates their sign-in, builds their
// profile from the gift details (approved, address, phone, allergies), puts the gift on as credit,
// links the request, and emails them a welcome with a link to set their password. On first sign-in
// the app asks them to check their allergies and tastes (users.intake_pending).
//
// Netlify env: SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_KEY
const EMAIL_FROM = process.env.EMAIL_FROM || 'Dinner with Charles <onboarding@resend.dev>'
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || 'info@dinnerwithcharles.com'
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const missing = ['SUPABASE_SERVICE_ROLE_KEY', 'RESEND_API_KEY'].filter(k => !process.env[k])
  if (missing.length) return json(500, { error: `Missing ${missing.join(', ')}` })

  // Only the admin
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return json(401, { error: 'Not signed in' })
  const asCaller = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } })
  const { data: { user } = {}, error: authError } = await asCaller.auth.getUser(token)
  if (authError || !user || !isAdminEmail(user.email)) return json(403, { error: 'Admins only' })

  let payload
  try { payload = await req.json() } catch { return json(400, { error: 'Invalid JSON' }) }
  const id = payload?.id
  if (!UUID.test(id || '')) return json(400, { error: 'id is required' })

  const admin = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const { data: gift, error: giftError } = await admin.from('gift_requests').select('*').eq('id', id).maybeSingle()
  if (giftError) return json(500, { error: giftError.message })
  if (!gift) return json(404, { error: 'Gift not found' })
  if (!gift.paid_at) return json(409, { error: 'This gift has not been paid for yet' })
  if (gift.linked_email) return json(409, { error: `Already linked to ${gift.linked_email}` })
  const email = String(gift.recipient_email || '').trim().toLowerCase()
  if (!email) return json(409, { error: 'The buyer did not give the recipient’s email. Add it to the request first.' })

  // Their sign-in: a new auth user, or the one that already exists for this email
  let userId = null
  const { data: created, error: createError } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { gift_request_id: gift.id } })
  if (!createError) userId = created.user.id
  else {
    const { data: existing } = await admin.from('users').select('id').ilike('email', email).maybeSingle()
    if (!existing) return json(500, { error: 'Could not create their sign-in: ' + createError.message })
    userId = existing.id
  }

  // Their profile, from the gift. An existing customer keeps what they have; blanks are filled in.
  const [first, ...rest] = String(gift.recipient_name || '').trim().split(/\s+/)
  const { data: current } = await admin.from('users').select('*').eq('id', userId).maybeSingle()
  const keep = (field, value) => (current && current[field] != null && String(current[field]).trim() !== '') ? current[field] : value
  const profile = {
    id: userId,
    email,
    first_name: keep('first_name', first || null),
    last_name: keep('last_name', rest.join(' ') || null),
    name: keep('name', gift.recipient_name),
    delivery_address: keep('delivery_address', gift.recipient_address),
    apartment: keep('apartment', gift.recipient_apartment),
    delivery_instructions: keep('delivery_instructions', gift.recipient_building_notes),
    delivery_phone: keep('delivery_phone', gift.recipient_phone),
    phone_number: keep('phone_number', gift.recipient_phone),
    allergies: keep('allergies', gift.allergies),
    delivery_option: keep('delivery_option', 'home'),
    approval_status: 'approved',
    heard_about: keep('heard_about', 'Gift'),
    heard_about_detail: keep('heard_about_detail', `Gift from ${gift.buyer_name} (${gift.package_weeks} weeks)`),
    intake_pending: true
  }
  const { error: profileError } = await admin.from('users').upsert(profile, { onConflict: 'id' })
  if (profileError) return json(500, { error: 'Could not save their profile: ' + profileError.message })

  // The gift as credit: one full week's price per week bought
  const cents = gift.package_weeks * CARD_PRICE * 100
  const { error: creditError } = await admin.from('referral_credits').insert({ owner_email: email, amount_cents: cents, note: `Gift from ${gift.buyer_name}: ${gift.package_weeks} weeks for ${gift.recipient_name}` })
  if (creditError) return json(500, { error: 'Profile saved, but could not add the credit: ' + creditError.message })
  await admin.from('gift_requests').update({ linked_email: email, status: 'confirmed' }).eq('id', gift.id)

  // The welcome, with a link that signs them in and asks for a password
  const siteUrl = process.env.URL || new URL(req.url).origin
  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: siteUrl } })
  if (linkError) return json(500, { error: 'Account ready, but could not make their sign-in link: ' + linkError.message })
  const message = giftWelcomeEmail({ gift, profile, link: linkData.properties?.action_link || linkData.action_link, siteUrl })
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { data: sent, error: sendError } = await resend.emails.send({ from: EMAIL_FROM, to: email, replyTo: EMAIL_REPLY_TO, subject: message.subject, html: message.html })
  await admin.rpc('log_email', { p_kind: 'gift_welcome', p_email: email, p_subject: message.subject, p_status: sendError ? 'failed' : 'sent', p_resend_id: sent?.id || null, p_error: sendError ? (sendError.message || String(sendError)) : null, p_order_id: null, p_delivery_date: gift.first_delivery }).then(() => {}, () => {})
  if (sendError) return json(502, { error: 'Account and credit are ready, but the welcome email failed: ' + sendError.message, email })
  return json(200, { ok: true, email, credit_cents: cents })
}
