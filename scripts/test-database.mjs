import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { Client } from 'pg'
import { testSlotAlerts } from './test-slot-alerts-db.mjs'
import { testOperations } from './test-operations-db.mjs'
import { localSettings } from './local-settings.mjs'

const base = new URL(process.env.PILOT_DB_URL ?? localSettings().DB_URL)
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('Test veritabanı yerel olmalı.')
const name = `zemin_test_${randomUUID().replaceAll('-', '')}`
const admin = new Client({ connectionString: base.href })
const connections = []
const actor = {
  a: 'aaaa0000-0000-4000-8000-000000000001',
  b: 'aaaa0000-0000-4000-8000-000000000002',
  c: 'aaaa0000-0000-4000-8000-000000000003',
  staff: 'aaaa0000-0000-4000-8000-000000000004',
  low: 'aaaa0000-0000-4000-8000-000000000005',
}
await admin.connect()
let created = false

async function connect() {
  const connection = new Client({ connectionString: base.href })
  await connection.connect()
  connections.push(connection)
  return connection
}

async function login(connection, id) {
  await connection.query('set role authenticated')
  await connection.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}

async function action(connection, operation, payload, id = randomUUID()) {
  const result = await connection.query('select public.pilot_action($1,$2,$3) as value', [operation, payload, id])
  return result.rows[0].value.id
}

const dashboard = async connection => (await connection.query('select public.pilot_dashboard() as value')).rows[0].value

try {
  await admin.query(`create database ${name} template template0`)
  created = true
  base.pathname = `/${name}`
  const db = await connect()
  await db.query(`
    do $$begin
      if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
    end$$;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
  `)
  await db.query(await readFile('supabase/migrations/20261128000100_pilot.sql', 'utf8'))
  const students = await Promise.all([connect(), connect(), connect(), connect()])
  const [a, b, c, low] = students
  const staff = await connect()
  for (const [label, id] of Object.entries(actor)) {
    await db.query('insert into auth.users values ($1)', [id])
    await db.query('insert into pilot.profiles values ($1,$2,$3)', [id, label, label === 'staff' ? 'staff' : 'student'])
    if (['a', 'b', 'c'].includes(label)) {
      await db.query("insert into pilot.ledger(member,kind,reference,amount) values ($1,'initial_credit',$1,100000)", [id])
    }
  }

  const facility = (await db.query("insert into pilot.facilities(name,sport,price) values ('Saha A','Futbol',60000),('Saha B','Futbol',20000) returning id")).rows
  await db.query('insert into pilot.staff_facilities values ($1,$2)', [actor.staff, facility[0].id])
  const slots = (await db.query(`insert into pilot.slots(facility,starts_at,published)
    select $1, date_trunc('hour',now()) + hours * interval '1 hour', hours <> 48
    from unnest(array[24,48,72,1,-2,240]) hours returning id, starts_at`, [facility[0].id])).rows
  await Promise.all([login(a, actor.a), login(b, actor.b), login(c, actor.c), login(low, actor.low), login(staff, actor.staff)])

  await assert.rejects(a.query('select * from pilot.ledger'), /permission denied/)
  assert.equal((await dashboard(staff)).facilities.length, 1)
  await assert.rejects(action(staff, 'facility_rules', { id: facility[1].id, price: 1, advance_days: 1, cancel_minutes: 1 }), /FORBIDDEN/)
  await assert.rejects(action(a, 'publish_slot', { id: slots[1].id, published: true }), /FORBIDDEN/)
  await assert.rejects(action(low, 'reserve', { id: slots[0].id, price: 60000 }), /INSUFFICIENT_BALANCE/)
  for (const slot of [slots[1], slots[4], slots[5]]) {
    await assert.rejects(action(a, 'reserve', { id: slot.id, price: 60000 }), /INVALID_SLOT/)
  }
  await assert.rejects(action(a, 'reserve', { id: slots[0].id, price: 59000 }), /PRICE_CHANGED/)
  const slotPayload = { id: slots[0].id, price: 60000 }
  const first = randomUUID()
  const second = randomUUID()
  const race = await Promise.allSettled([action(a, 'reserve', slotPayload, first), action(b, 'reserve', slotPayload, second)])
  const [owner, rival, ownerRequest] = race[0].status === 'fulfilled' ? [a, b, first] : [b, a, second]
  assert.equal(race.filter(result => result.status === 'fulfilled').length, 1)
  assert.match(race.find(result => result.status === 'rejected').reason.message, /SLOT_TAKEN/)
  const reservation = await action(owner, 'reserve', slotPayload, ownerRequest)
  assert.equal((await dashboard(owner)).balance, 40000)
  assert.equal((await dashboard(rival)).balance, 100000)
  await assert.rejects(action(owner, 'reserve', { id: slots[2].id, price: 60000 }, ownerRequest), /REQUEST_REUSED/)
  await assert.rejects(action(rival, 'create_listing', { id: reservation, description: 'Test', capacity: 1, price: 5000 }), /FORBIDDEN/)
  const listing = await action(owner, 'create_listing', { id: reservation, description: 'Test', capacity: 1, price: 5000 })
  const pendingA = await action(rival, 'apply', { id: listing })
  const pendingB = await action(c, 'apply', { id: listing })
  await assert.rejects(action(rival, 'apply', { id: listing }), /ALREADY_EXISTS/)
  await assert.rejects(action(rival, 'decide', { id: pendingA, accepted: true }), /FORBIDDEN/)
  assert.equal((await dashboard(rival)).applications.length, 1)
  const decisions = await Promise.allSettled([
    action(owner, 'decide', { id: pendingA, accepted: true }), actionForSameActor(pendingB),
  ])
  assert.equal(decisions.filter(result => result.status === 'fulfilled').length, 1)
  assert.match(decisions.find(result => result.status === 'rejected').reason.message, /LISTING_FULL/)
  const denied = decisions[0].status === 'fulfilled' ? pendingB : pendingA
  await action(owner, 'decide', { id: denied, accepted: false })
  const cancelId = randomUUID()
  await action(owner, 'cancel', { id: reservation }, cancelId)
  await action(owner, 'cancel', { id: reservation }, cancelId)
  assert.equal((await dashboard(owner)).balance, 100000)
  assert.equal((await dashboard(rival)).balance, 100000)
  assert.equal((await dashboard(c)).balance, 100000)
  assert.equal((await dashboard(owner)).listings[0].status, 'cancelled')
  assert.equal((await dashboard(rival)).slots.find(slot => slot.id === slots[0].id).booked, false)

  const late = await action(owner, 'reserve', { id: slots[3].id, price: 60000 })
  await assert.rejects(action(owner, 'cancel', { id: late }), /CANCELLATION_CLOSED/)
  await action(staff, 'publish_slot', { id: slots[1].id, published: true })
  assert.equal((await dashboard(a)).slots.some(slot => slot.id === slots[1].id), true)
  await action(staff, 'add_slot', { id: facility[0].id, starts_at: new Date(Math.floor(Date.now() / 3600000) * 3600000 + 96 * 3600000).toISOString() })

  const live = await action(owner, 'create_listing', { id: late, description: 'Oyun', capacity: 2, price: 5000 })
  const accepted = await action(rival, 'apply', { id: live })
  const expires = await action(c, 'apply', { id: live })
  await action(owner, 'decide', { id: accepted, accepted: true })
  await db.query('update pilot.slots set starts_at = $2::timestamptz - interval \'1 hour\' where id = $1', [slots[3].id, slots[4].starts_at])
  await db.query('select pilot.settle_due(); select pilot.settle_due()')
  assert.equal((await dashboard(owner)).balance, 44500)
  assert.equal((await dashboard(rival)).balance, 95000)
  assert.equal((await dashboard(c)).balance, 100000)
  const status = (await db.query('select status from pilot.applications where id = $1', [expires])).rows[0].status
  assert.equal(status, 'expired')
  const fee = (await db.query("select sum(amount)::int as amount from pilot.ledger where kind = 'platform_fee'")).rows[0].amount
  assert.equal(fee, 500)
  console.log('Veritabanı testleri geçti: yetkiler, eşzamanlı rezervasyon ve kontenjan, bakiye, idempotency, iptal ve maç başlangıcı.')

  await db.query(await readFile('supabase/migrations/20261128000300_campus_offers.sql', 'utf8'))
  const guest = await connect()
  await guest.query('set role anon')
  const offerAction = async (connection, operation, payload) =>
    (await connection.query('select public.campus_offer_action($1,$2) as value', [operation, payload])).rows[0].value
  const readOffers = async () => (await guest.query('select public.campus_offers() as value')).rows[0].value
  const readPartners = async () => (await guest.query('select public.campus_partners() as value')).rows[0].value
  const grants = (await guest.query(`select
    has_function_privilege('public.campus_offers_admin()', 'execute') as admin,
    has_function_privilege('public.campus_offer_action(text,jsonb)', 'execute') as action`)).rows[0]
  assert.deepEqual(grants, { admin: false, action: false })
  await assert.rejects(offerAction(staff, 'business', {}), /FORBIDDEN/)
  await db.query('insert into pilot.offer_operators values ($1), ($2)', [actor.staff, actor.a])
  await assert.rejects(offerAction(a, 'business', {}), /FORBIDDEN/)
  await assert.rejects(a.query('select public.campus_offers_admin()'), /FORBIDDEN/)
  await assert.rejects(guest.query('select * from pilot.campaign_placements'), /permission denied/)

  const place = { name: 'Kampüs İşletmesi', category: 'food', address: 'Çiftlikköy', longitude: 34.53, latitude: 36.78, active: true }
  const partner = await offerAction(staff, 'business', place)
  assert.equal((await readPartners())[0].id, partner)
  assert.deepEqual(await readOffers(), [])
  const hoursFromNow = hours => new Date(Date.now() + 3600000 * hours).toISOString()
  const campaign = { business: partner, title: 'Öğrenci menüsü', description: 'Öğrencilere ikram', terms: 'Öğrenci kartıyla',
    starts_at: hoursFromNow(-24), ends_at: hoursFromNow(48), published: false }
  const campaignId = await offerAction(staff, 'campaign', campaign)
  await offerAction(staff, 'campaign', { ...campaign, starts_at: hoursFromNow(1), published: true })
  await offerAction(staff, 'campaign', { ...campaign, ends_at: hoursFromNow(-1), published: true })
  assert.deepEqual(await readOffers(), [])
  await offerAction(staff, 'campaign', { ...campaign, id: campaignId, published: true })
  assert.equal((await readOffers())[0].sponsored_until, null)
  const placement = { campaign: campaignId, amount: 30000, payment_reference: 'DEMO-1',
    starts_at: hoursFromNow(-1), ends_at: hoursFromNow(12) }
  await assert.rejects(offerAction(staff, 'placement', { ...placement, ends_at: hoursFromNow(72) }), /INVALID_PLACEMENT_WINDOW/)
  const placementId = await offerAction(staff, 'placement', placement)
  await assert.rejects(offerAction(staff, 'placement', placement), /duplicate key/)
  const publicOffers = await readOffers()
  assert.equal(publicOffers.length, 1)
  assert.equal(Date.parse(publicOffers[0].sponsored_until), Date.parse(placement.ends_at))
  assert.deepEqual(Object.keys(publicOffers[0]).sort(), ['address', 'business_id', 'business_name', 'category', 'code',
    'description', 'ends_at', 'id', 'latitude', 'longitude', 'sponsored_until', 'starts_at', 'terms', 'title'])
  const privatePlacements = (await staff.query('select public.campus_offers_admin() as value')).rows[0].value.placements
  assert.equal(privatePlacements[0].payment_reference, placement.payment_reference)
  await offerAction(staff, 'cancel_placement', { id: placementId })
  await offerAction(staff, 'placement', { ...placement, starts_at: hoursFromNow(3), payment_reference: 'DEMO-2' })
  assert.equal((await readOffers())[0].sponsored_until, null)
  await offerAction(staff, 'business', { ...place, id: partner, active: false })
  assert.deepEqual(await readOffers(), [])
  assert.deepEqual(await readPartners(), [])
  console.log('Fırsat testleri geçti: işletme görünürlüğü, kampanya yayını, görevli yetkileri ve sponsorluk.')

  await db.query(await readFile('supabase/migrations/20261128000400_offer_redemptions.sql', 'utf8'))
  const cashierA = await connect()
  const cashierB = await connect()
  const wrongCashier = await connect()
  const cashiers = [cashierA, cashierB, wrongCashier]
  const cashierIds = [randomUUID(), randomUUID(), randomUUID()]
  const otherPartner = await offerAction(staff, 'business', { ...place, name: 'Diğer İşletme' })
  await offerAction(staff, 'business', { ...place, id: partner })
  await offerAction(staff, 'campaign', { ...campaign, id: campaignId, code: 'ORTAK-KOD', published: true })
  for (const [index, id] of cashierIds.entries()) {
    await db.query('insert into auth.users values ($1)', [id])
    await db.query("insert into pilot.profiles values ($1,'Kasa','staff')", [id])
    await db.query('insert into pilot.business_cashiers values ($1,$2)', [index === 2 ? otherPartner : partner, id])
    await login(cashiers[index], id)
  }
  const codeFor = async (connection, offerId = campaignId) =>
    (await connection.query('select public.campus_offer_code($1) as value', [offerId])).rows[0].value
  const redeem = async (connection, businessId, code) =>
    (await connection.query('select public.campus_offer_redeem($1,$2) as value', [businessId, code])).rows[0].value
  const changeVerification = (connection, enabled) => connection.query('select public.campus_offer_verification($1,$2)', [campaignId, enabled])
  const cashierAssignments = (await cashierA.query('select public.campus_cashier_businesses() as value')).rows[0].value
  assert.deepEqual(cashierAssignments, [{ id: partner, name: place.name }])
  assert.equal((await dashboard(cashierA)).facilities.length, 0)
  await assert.rejects(offerAction(cashierA, 'business', place), /FORBIDDEN/)
  await assert.rejects(codeFor(cashierA), /FORBIDDEN/)
  await assert.rejects(changeVerification(cashierA, true), /FORBIDDEN/)
  await assert.rejects(codeFor(a), /OFFER_UNAVAILABLE/)
  assert.equal((await readOffers())[0].code, 'ORTAK-KOD')
  await changeVerification(staff, true)
  assert.equal((await readOffers())[0].code, null)
  assert.equal((await readOffers())[0].verified_redemption, true)
  assert.equal((await guest.query("select has_function_privilege('public.campus_offer_code(uuid)','execute') as allowed")).rows[0].allowed, false)
  const issued = await codeFor(a)
  assert.match(issued.code, /^[0-9A-F]{12}$/)
  assert.deepEqual(await codeFor(a), issued)
  assert.notEqual((await codeFor(b)).code, issued.code)
  await assert.rejects(redeem(a, partner, issued.code), /FORBIDDEN/)
  await assert.rejects(redeem(wrongCashier, partner, issued.code), /FORBIDDEN/)
  await assert.rejects(redeem(wrongCashier, otherPartner, issued.code), /INVALID_CODE/)
  await assert.rejects(redeem(staff, partner, issued.code), /FORBIDDEN/)
  const spacedCode = issued.code.toLowerCase().match(/.{4}/g).join(' ')
  const attempts = await Promise.allSettled([redeem(cashierA, partner, spacedCode), redeem(cashierB, partner, spacedCode)])
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1)
  assert.match(attempts.find(result => result.status === 'rejected').reason.message, /CODE_USED/)
  const used = await codeFor(a)
  assert.equal(used.code, null)
  assert.ok(used.redeemed_at)
  const expiring = await codeFor(c)
  await db.query("update pilot.offer_redemptions set expires_at = now() - interval '1 second' where campaign = $1 and student = $2", [campaignId, actor.c])
  await assert.rejects(redeem(cashierA, partner, expiring.code), /CODE_EXPIRED/)
  const replacement = await codeFor(c)
  assert.notEqual(replacement.code, expiring.code)
  await assert.rejects(redeem(cashierA, partner, expiring.code), /INVALID_CODE/)
  await changeVerification(staff, false)
  await assert.rejects(redeem(cashierA, partner, replacement.code), /CODE_EXPIRED/)
  await assert.rejects(codeFor(c), /OFFER_UNAVAILABLE/)
  console.log('Kasa testleri geçti: işletme kapsamı, süresi dolan kodu yenileme, eşzamanlı onay ve tekrar kullanım yasağı.')

  await db.query(await readFile('supabase/migrations/20261128000500_profile_and_offer_reporting.sql', 'utf8'))
  const rename = async (connection, name) => (await connection.query(
    'select public.pilot_update_display_name($1) as value', [name])).rows[0].value
  assert.equal(await rename(a, '  Deniz   Pilot  '), 'Deniz Pilot')
  assert.equal((await dashboard(a)).profile.name, 'Deniz Pilot')
  assert.equal((await dashboard(b)).profile.name, 'b')
  await assert.rejects(rename(a, ' '), /INVALID_DISPLAY_NAME/)
  assert.equal((await guest.query("select has_function_privilege('public.pilot_update_display_name(text)','execute') as allowed")).rows[0].allowed, false)

  const engagement = (connection, type, id = campaignId) => connection.query(
    'select public.campus_offer_engagement($1,$2)', [id, type])
  const report = async (connection, business) => (await connection.query(
    'select public.campus_offer_report($1) as value', [business])).rows[0].value
  await Promise.all([engagement(a, 'view'), engagement(a, 'view'), engagement(b, 'view')])
  await engagement(a, 'map')
  await engagement(a, 'map')
  await engagement(staff, 'view')
  await engagement(b, 'unknown')
  const row = (await report(cashierA, partner)).find(item => item.id === campaignId)
  assert.deepEqual([row.views, row.map_visits, row.redemptions], [2, 1, 1])
  assert.equal('student' in row, false)
  assert.deepEqual(await report(wrongCashier, otherPartner), [])
  assert.deepEqual(await report(staff, partner), await report(cashierA, partner))
  await assert.rejects(report(a, partner), /FORBIDDEN/)
  await assert.rejects(report(wrongCashier, partner), /FORBIDDEN/)
  await assert.rejects(offerAction(staff, 'campaign', { ...campaign, id: campaignId, business: otherPartner }), /CAMPAIGN_BUSINESS_LOCKED/)
  console.log('Profil ve rapor testleri geçti: hesap kapsamı, tekil öğrenci sayımı ve işletme erişimi.')

  await db.query(await readFile('supabase/migrations/20261128000600_student_details.sql', 'utf8'))
  const loadDetails = async connection => (await connection.query('select public.pilot_student_details() as value')).rows[0].value
  const saveDetails = async (connection, name, details) => (await connection.query(
    'select public.pilot_save_student_details($1,$2) as value', [name, details])).rows[0].value
  const blankDetails = { faculty: null, department: null, study_year: null, sports: [] }
  assert.deepEqual(await loadDetails(a), blankDetails)
  const privateDetails = { faculty: 'Mühendislik Fakültesi', department: 'Bilgisayar Mühendisliği',
    study_year: '3', sports: ['swimming', 'tennis'] }
  assert.deepEqual(await saveDetails(a, 'Deniz Öğrenci', { ...privateDetails, faculty: '  Mühendislik   Fakültesi  ',
    sports: [...privateDetails.sports, 'swimming'] }), { name: 'Deniz Öğrenci', ...privateDetails })
  assert.deepEqual(await loadDetails(a), privateDetails)
  assert.deepEqual(await loadDetails(b), blankDetails)
  assert.equal(await loadDetails(staff), null)
  await assert.rejects(staff.query('select * from pilot.student_details'), /permission denied/)
  await assert.rejects(saveDetails(staff, 'Görevli', privateDetails), /FORBIDDEN/)
  await assert.rejects(saveDetails(a, 'Kaydedilmemeli', { ...privateDetails, sports: ['unknown'] }), /INVALID_STUDENT_DETAILS/)
  assert.equal((await dashboard(a)).profile.name, 'Deniz Öğrenci')
  assert.equal('faculty' in (await dashboard(a)).profile, false)
  assert.deepEqual(await saveDetails(a, 'Deniz Öğrenci', blankDetails), { name: 'Deniz Öğrenci', ...blankDetails })
  assert.deepEqual(await loadDetails(a), blankDetails)
  console.log('Öğrenci ayrıntıları testleri geçti: kaydetme, temizleme, doğrulama ve hesap izolasyonu.')

  await db.query(await readFile('supabase/migrations/20261128000700_saved_campus_offers.sql', 'utf8'))
  const savedFor = async connection => (await connection.query('select public.campus_saved_offers() as value')).rows[0].value
  const setSaved = async (connection, id, saved) => (await connection.query(
    'select public.campus_set_offer_saved($1,$2) as value', [id, saved])).rows[0].value
  assert.deepEqual(await savedFor(a), [])
  assert.deepEqual(await savedFor(staff), [])
  await assert.rejects(setSaved(staff, campaignId, true), /FORBIDDEN/)
  assert.equal((await guest.query("select has_function_privilege('public.campus_saved_offers()','execute') as allowed")).rows[0].allowed, false)
  await assert.rejects(setSaved(a, randomUUID(), true), /OFFER_UNAVAILABLE/)
  assert.equal(await setSaved(a, campaignId, true), true)
  assert.equal(await setSaved(a, campaignId, true), true)
  assert.deepEqual(await savedFor(a), [campaignId])
  assert.deepEqual(await savedFor(b), [])
  assert.equal(await setSaved(a, campaignId, false), false)
  assert.deepEqual(await savedFor(a), [])
  assert.equal(await setSaved(a, campaignId, true), true)
  assert.equal(await setSaved(b, campaignId, true), true)
  assert.equal(await setSaved(b, campaignId, false), false)
  const savedReport = (await report(cashierA, partner)).find(item => item.id === campaignId)
  assert.equal(savedReport.saves, 2)
  assert.deepEqual(await report(wrongCashier, otherPartner), [])
  await offerAction(staff, 'campaign', { ...campaign, id: campaignId, ends_at: hoursFromNow(-1), published: true })
  await assert.rejects(setSaved(b, campaignId, true), /OFFER_UNAVAILABLE/)
  assert.equal((await readOffers()).some(offer => offer.id === campaignId), false)
  assert.equal(await setSaved(a, campaignId, false), false)
  assert.deepEqual(await savedFor(a), [])
  console.log('Fırsat kayıt testleri geçti: öğrenci kapsamı, geçerlilik, kaldırma ve tekil kaydetme sayısı.')

  await db.query(await readFile('supabase/migrations/20261128000800_team_coordination.sql', 'utf8'))
  const chatSlot = (await db.query(`insert into pilot.slots(facility,starts_at)
    values ($1, date_trunc('hour', now()) + interval '110 hours') returning id, starts_at`, [facility[1].id])).rows[0]
  const chatReservation = await action(a, 'reserve', { id: chatSlot.id, price: 20000 })
  const chatListing = await action(a, 'create_listing', { id: chatReservation, description: 'Koordinasyon testi', capacity: 1, price: 500 })
  const applicationId = await action(b, 'apply', { id: chatListing })
  const sendTeam = async (connection, type, at = null, request = randomUUID()) => (await connection.query(
    'select public.pilot_send_team_message($1,$2,$3,$4) as value', [applicationId, type, at, request])).rows[0].value
  const teamInbox = async connection => (await connection.query('select public.pilot_team_inbox() as value')).rows[0].value
  const readTeam = async connection => (await connection.query(
    'select public.pilot_read_team_thread($1) as value', [applicationId])).rows[0].value
  const proposed = new Date(Date.parse(chatSlot.starts_at) - 30 * 60_000).toISOString()
  assert.deepEqual(await teamInbox(a), [])
  assert.equal((await readTeam(b)).other_name, 'Deniz Öğrenci')
  assert.equal((await readTeam(a)).writable, true)
  await assert.rejects(readTeam(c), /FORBIDDEN/)
  await assert.rejects(sendTeam(c, 'see_you'), /FORBIDDEN/)
  await assert.rejects(sendTeam(staff, 'see_you'), /FORBIDDEN/)
  await assert.rejects(sendTeam(a, 'free_text'), /INVALID_INPUT/)
  await assert.rejects(sendTeam(a, 'meet_at'), /INVALID_INPUT/)
  await assert.rejects(sendTeam(a, 'see_you', proposed), /INVALID_INPUT/)
  await assert.rejects(sendTeam(a, 'meet_at', hoursFromNow(-2)), /INVALID_MEETING_TIME/)
  await assert.rejects(sendTeam(a, 'meet_at', new Date(Date.parse(proposed) + 60_000).toISOString()), /INVALID_MEETING_TIME/)
  await assert.rejects(sendTeam(a, 'meet_at', new Date(Date.parse(chatSlot.starts_at) + 900_000).toISOString()), /INVALID_MEETING_TIME/)
  const delivery = randomUUID()
  const aOtherSession = await connect()
  await login(aOtherSession, actor.a)
  const sent = await Promise.all([sendTeam(a, 'meet_at', proposed, delivery), sendTeam(aOtherSession, 'meet_at', proposed, delivery)])
  assert.equal(sent[0], sent[1])
  await assert.rejects(sendTeam(a, 'see_you', null, delivery), /REQUEST_REUSED/)
  assert.equal((await teamInbox(b))[0].unread, 1)
  assert.equal((await teamInbox(a))[0].unread, 0)
  assert.deepEqual(await teamInbox(c), [])
  assert.deepEqual(await teamInbox(staff), [])
  const received = await readTeam(b)
  assert.equal(received.messages.length, 1)
  assert.equal(received.messages[0].mine, false)
  assert.equal(Date.parse(received.messages[0].proposed_at), Date.parse(proposed))
  assert.equal('sender' in received.messages[0], false)
  assert.equal((await teamInbox(b))[0].unread, 0)
  await action(a, 'decide', { id: applicationId, accepted: true })
  await sendTeam(b, 'see_you')
  assert.equal((await teamInbox(a))[0].unread, 1)
  assert.equal((await readTeam(a)).messages.at(-1).template, 'see_you')
  for (let i = 0; i < 5; i++) await sendTeam(b, 'at_entrance')
  await assert.rejects(sendTeam(b, 'see_you'), /MESSAGE_RATE_LIMIT/)
  await action(a, 'cancel', { id: chatReservation })
  await assert.rejects(sendTeam(b, 'see_you'), /THREAD_CLOSED/)
  assert.equal((await readTeam(b)).writable, false)
  assert.equal((await readTeam(b)).messages.length, 7)
  console.log('Takım mesajı testleri geçti: katılımcı kapsamı, saat doğrulama, eşzamanlı gönderim, okunma ve kapanan konuşma.')

  await db.query(await readFile('supabase/migrations/20261128000900_listing_facilities.sql', 'utf8'))
  assert.equal((await dashboard(a)).listings.find(item => item.id === chatListing).facility_id, facility[1].id)
  assert.equal((await dashboard(b)).listings.find(item => item.id === chatListing).facility_id, facility[1].id)
  assert.equal((await dashboard(c)).listings.some(item => item.id === chatListing), false)
  console.log('İlan tesis kimliği ve mevcut görünürlük testleri geçti.')

  await db.query(await readFile('supabase/migrations/20261128001000_slot_alerts_and_sport_order.sql', 'utf8'))
  await testSlotAlerts({ db, a, b, c, staff, guest, facility: facility[1], action, dashboard, saveDetails })

  await db.query(await readFile('supabase/migrations/20261129000100_campus_facility_links.sql', 'utf8'))
  await db.query("update pilot.facilities set campus_map_key='vadi-tennis' where id=$1", [facility[1].id])
  await assert.rejects(db.query("update pilot.facilities set campus_map_key='vadi-tennis' where id=$1", [facility[0].id]), /duplicate key/)
  await assert.rejects(db.query("update pilot.facilities set campus_map_key='missing-point' where id=$1", [facility[0].id]), /check constraint/)
  const publicLinks = (await guest.query('select public.pilot_campus_bookable() as value')).rows[0].value
  assert.deepEqual(publicLinks, [{ facility_id: facility[1].id, map_key: 'vadi-tennis' }])
  assert.equal((await dashboard(a)).facilities.find(item => item.id === facility[1].id).campus_map_key, 'vadi-tennis')
  console.log('Kampüs tesis bağlantısı testleri geçti: herkese açık alanlar, tekillik ve geçerli harita noktası.')

  await db.query(await readFile('supabase/migrations/20261210000100_operations_hardening.sql', 'utf8'))
  await testOperations({ db, a, b, c, staff, guest, facility: facility[0], otherFacility: facility[1], action, dashboard })
  console.log('İşletim testleri geçti: girdi doğrulama, toplu saat, kullanım sınırı, ilan fiyat sınırı, başvuru geri çekme, görevli iptali, mutabakat yalıtımı, para değişmezleri ve fonksiyon yetkileri.')
  await db.query(await readFile('supabase/migrations/20261210000300_operations_health.sql', 'utf8'))
  const health = async connection => (await connection.query('select public.pilot_operations_health() as value')).rows[0].value
  await assert.rejects(health(b), /FORBIDDEN/)
  await assert.rejects(guest.query('select public.pilot_operations_health()'), /permission denied/)
  const healthy = await health(staff)
  assert.deepEqual([healthy.overdue_listings, healthy.stale_pushes, healthy.ledger_drift, healthy.settlement], [0, 0, 0, null])
  const { rows: [drifting] } = await db.query("select id, price from pilot.applications where status = 'expired' limit 1")
  await db.query("update pilot.applications set status = 'pending' where id = $1", [drifting.id])
  assert.equal((await health(staff)).ledger_drift, 1)
  await db.query("update pilot.applications set status = 'expired' where id = $1", [drifting.id])
  console.log('Operasyon sağlığı testleri geçti: operatör kapsamı, gecikmiş mutabakat, bildirim kuyruğu ve defter tutarlılığı.')

  await db.query(await readFile('supabase/migrations/20261211000200_match_join.sql', 'utf8'))
  {
    // Two new courts, so earlier tests' bookings and per-facility limits do not interfere.
    const [north, south] = (await db.query("insert into pilot.facilities(name,sport,price) values ('Saha K','Futbol',20000),('Saha G','Futbol',20000) returning id")).rows
    const hour = offset => `date_trunc('hour', now()) + interval '${offset} hours'`
    const slotAt = async (court, offset) => (await db.query(`insert into pilot.slots(facility,starts_at) values ($1, ${hour(offset)}) returning id`, [court.id])).rows[0].id
    const statusOf = async (connection, listingId) => (await dashboard(connection)).applications.find(item => item.listing === listingId && item.mine)?.status
    const [northEarly, southEarly, northLate] = [await slotAt(north, 30), await slotAt(south, 30), await slotAt(north, 31)]

    const aBooking = await action(a, 'reserve', { id: northEarly, price: 20000 })
    await assert.rejects(action(a, 'create_listing', { id: aBooking, description: 'Maç', capacity: 2, price: 5000, approval: 'evet' }), /INVALID_INPUT/)
    const direct = await action(a, 'create_listing', { id: aBooking, description: 'Maç', capacity: 2, price: 5000 })
    assert.equal((await dashboard(a)).listings.find(item => item.id === direct).approval, false)
    await action(b, 'apply', { id: direct })
    assert.equal(await statusOf(b, direct), 'accepted', 'Onay istemeyen maça katılım hemen kabul edilmeli.')

    // c's own booking at the same hour blocks joining a's match; b, already in a's match, cannot join c's.
    const cBooking = await action(c, 'reserve', { id: southEarly, price: 20000 })
    await assert.rejects(action(c, 'apply', { id: direct }), /TIME_CONFLICT/)
    const clash = await action(c, 'create_listing', { id: cBooking, description: 'Maç', capacity: 1, price: 5000 })
    await assert.rejects(action(b, 'apply', { id: clash }), /TIME_CONFLICT/)

    // An approval listing keeps requests pending; accepting the last place releases the others.
    const cLate = await action(c, 'reserve', { id: northLate, price: 20000 })
    const approval = await action(c, 'create_listing', { id: cLate, description: 'Maç', capacity: 1, price: 5000, approval: true })
    const bRequest = await action(b, 'apply', { id: approval })
    await action(a, 'apply', { id: approval })
    assert.deepEqual([await statusOf(b, approval), await statusOf(a, approval)], ['pending', 'pending'])
    await action(c, 'decide', { id: bRequest, accepted: true })
    assert.deepEqual([await statusOf(b, approval), await statusOf(a, approval)], ['accepted', 'rejected'])
    assert.equal((await health(staff)).ledger_drift, 0)
  }
  console.log('Maça katılım testleri geçti: doğrudan katılım, onaylı katılım, aynı saat çakışması ve defter tutarlılığı.')

  async function actionForSameActor(id) {
    const connection = await connect()
    await login(connection, owner === a ? actor.a : actor.b)
    return action(connection, 'decide', { id, accepted: true })
  }
} finally {
  await Promise.all(connections.map(connection => connection.end()))
  if (created) await admin.query(`drop database ${name}`)
  await admin.end()
}
