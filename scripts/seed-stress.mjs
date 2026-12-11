// Fills the local Supabase stack with a busy campus: many students, facilities, hours, bookings, matches,
// requests, messages, followed hours, businesses and offers. Every booking, match and request goes through
// pilot_action as the student, so the data obeys the same rules (limits, conflicts, balances) as real use.
// Run after `npm run db:seed`. Local only; safe to rerun (new hours and actions are added each time).
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { createClient } from '@supabase/supabase-js'
import { localSettings } from './local-settings.mjs'

const config = localSettings()
if (new URL(config.API_URL).hostname !== '127.0.0.1' || new URL(config.DB_URL).hostname !== '127.0.0.1') {
  throw new Error('Bu komut yalnızca yerel Supabase ortamına test verisi ekler.')
}
const auth = createClient(config.API_URL, config.SERVICE_ROLE_KEY ?? config.SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.admin
const db = new Client({ connectionString: config.DB_URL })
await db.connect()

// Deterministic randomness, so reruns look alike.
let seed = 20261211
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const pick = items => items[Math.floor(random() * items.length)]
const chance = p => random() < p

const firstNames = ['Ahmet', 'Ayşe', 'Mehmet', 'Elif', 'Can', 'Zeynep', 'Emre', 'Selin', 'Burak', 'Deniz', 'Ece', 'Mert', 'İrem',
  'Kaan', 'Nisa', 'Oğuz', 'Defne', 'Barış', 'Ceren', 'Onur', 'Gizem', 'Tolga', 'Melis', 'Serkan', 'Yağmur', 'Umut', 'Büşra', 'Efe',
  'Damla', 'Arda']
const lastInitials = 'ABCDEFGHKLMNOPRSTUYZÇÖŞÜ'.split('')
const facilities = [
  ['Stadyum Koşu Pisti', 'Atletizm', 15000, 'stadium'], ['Kapalı Yüzme Havuzu · Kulvar 1', 'Yüzme', 25000, 'indoor-pool'],
  ['Güney Basketbol Sahası', 'Basketbol', 30000, 'south-basketball'], ['Güney Tenis Kortu 2', 'Tenis', 20000],
  ['Kuzey Basketbol Sahası', 'Basketbol', 30000, 'north-basketball'],
  ['Kuzey Halı Saha 1', 'Halı saha', 70000], ['Kuzey Halı Saha 2', 'Halı saha', 70000], ['Mühendislik Halı Saha', 'Halı saha', 65000],
  ['Yurtlar Halı Saha', 'Halı saha', 55000], ['Tıp Fakültesi Halı Saha', 'Halı saha', 60000],
  ['Tenis Kortu 3', 'Tenis', 20000], ['Tenis Kortu 4', 'Tenis', 20000], ['Tenis Kortu 5 (kapalı)', 'Tenis', 30000],
  ['Spor Salonu · Basketbol', 'Basketbol', 45000], ['Spor Salonu · Voleybol', 'Voleybol', 40000], ['Plaj Voleybolu Sahası', 'Voleybol', 25000],
  ['Kapalı Yüzme Havuzu · Kulvar 2', 'Yüzme', 25000], ['Kapalı Yüzme Havuzu · Kulvar 3', 'Yüzme', 25000],
  ['Masa Tenisi Salonu', 'Masa tenisi', 10000], ['Badminton Salonu', 'Badminton', 18000], ['Padel Kortu', 'Padel', 50000],
  ['Squash Salonu', 'Squash', 22000], ['Fitness Merkezi · Grup Dersi', 'Fitness', 12000], ['Okçuluk Alanı', 'Okçuluk', 15000],
]
const notes = ['Her seviyeye açık', 'Keyif maçı', 'Rekabetçi', 'Top bende', 'Kaleci lazım', 'Krampon gerekmez',
  'Akşam maçı, sonrasında çay', 'Yeni başlayanlar da gelebilir', 'Çiftler için eş arıyorum', 'Antrenman temposunda']
const businesses = [
  ['Kampüs Kahvecisi', 'food'], ['Fakülte Kantini', 'food'], ['Lezzet Dürüm', 'food'], ['Simit Sarayı Kampüs', 'food'],
  ['Mavi Pastane', 'food'], ['Öğrenci Lokantası', 'food'], ['Çay Bahçesi', 'food'], ['Pizza Kampüs', 'food'],
  ['Burger Durağı', 'food'], ['Smoothie Bar', 'food'], ['Kırtasiye Dünyası', 'study'], ['Fotokopi Merkezi', 'study'],
  ['Kitap Kafe', 'study'], ['Sahaf Köşesi', 'study'], ['Spor Market', 'sports'], ['Raket Atölyesi', 'sports'],
  ['Koşu Dükkanı', 'sports'], ['Bisiklet Tamir', 'other'], ['Berber Kampüs', 'other'], ['Telefon Servisi', 'other'],
  ['Kuru Temizleme', 'other'], ['Çiçekçi Papatya', 'other'],
]
const offers = {
  food: ['Menüye çay ikramı', 'Kahvede %20 öğrenci indirimi', 'İkinci kahve yarı fiyatına', 'Öğle menüsü 99 TL',
    'Tatlı yanında çay bizden', 'Sınav haftası gece indirimi'],
  study: ['10 sayfa ücretsiz çıktı', 'Ciltlemede %30 indirim', 'Kitaplarda %15 indirim', 'Defter alana kalem hediye'],
  sports: ['Raket kordajında %25 indirim', 'Krampon alana çorap hediye', 'Spor çantasında %20 indirim'],
  other: ['Saç kesiminde öğrenci fiyatı', 'Ekran değişiminde %10 indirim', 'Bisiklet bakımı 150 TL'],
}

async function as(member, sql, values) {
  await db.query('begin')
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [member])
    const result = await db.query(sql, values)
    await db.query('commit')
    return result.rows[0]
  } catch (error) {
    await db.query('rollback')
    throw error
  }
}
const action = (member, operation, payload) =>
  as(member, 'select public.pilot_action($1,$2,$3) as result', [operation, payload, randomUUID()]).then(row => row.result.id)
const tally = {}
async function attempt(label, run) {
  try {
    const value = await run()
    tally[label] = (tally[label] ?? 0) + 1
    return value
  } catch (error) {
    const key = `${label} ✗ ${error.message}`
    tally[key] = (tally[key] ?? 0) + 1
  }
}

try {
  // Students: 60 new accounts plus the two seeded ones, all with plenty of test balance.
  const existing = new Map()
  for (let page = 1; ; page++) {
    const { data, error } = await auth.listUsers({ page, perPage: 200 })
    if (error) throw error
    for (const account of data.users) existing.set(account.email, account.id)
    if (data.users.length < 200) break
  }
  const students = []
  for (let index = 1; index <= 60; index++) {
    const email = `kalabalik${String(index).padStart(2, '0')}@example.com`
    let id = existing.get(email)
    if (!id) {
      const { data, error } = await auth.createUser({ email, email_confirm: true })
      if (error) throw error
      id = data.user.id
    }
    const name = `${pick(firstNames)} ${pick(lastInitials)}.`
    await db.query('insert into pilot.profiles(id,name,role) values ($1,$2,$3) on conflict do nothing', [id, name, 'student'])
    students.push(id)
  }
  const main = existing.get('ogrenci1@example.com')
  const second = existing.get('ogrenci2@example.com')
  if (!main || !second) throw new Error('Önce npm run db:seed çalıştırın.')
  const everyone = [main, second, ...students]
  for (const id of everyone) {
    await db.query("insert into pilot.ledger(member,kind,reference,amount) values ($1,'initial_credit',$2,500000)", [id, randomUUID()])
  }
  await db.query(`update pilot.profiles set preferred_sports = $2 where id = $1`, [main, ['football', 'tennis']]).catch(() => {})

  // Facilities: map keys only where the campus map has a point; the rest are bookable but not on the map.
  const facilityIds = []
  for (const [name, sport, price, mapKey] of facilities) {
    const found = (await db.query('select id from pilot.facilities where name = $1', [name])).rows[0]
    const row = found ?? (await db.query('insert into pilot.facilities(name,sport,price) values ($1,$2,$3) returning id', [name, sport, price])).rows[0]
    if (mapKey) await db.query(`update pilot.facilities set campus_map_key = $2 where id = $1
      and not exists(select 1 from pilot.facilities where campus_map_key = $2)`, [row.id, mapKey])
    facilityIds.push(row.id)
  }
  const { rows: allFacilities } = await db.query('select id from pilot.facilities')
  // A week of hours, 08:00–22:00 Istanbul, for every facility.
  await db.query(`insert into pilot.slots(facility,starts_at)
    select f.id, (date_trunc('day', now() at time zone 'Europe/Istanbul') + d * interval '1 day' + h * interval '1 hour') at time zone 'Europe/Istanbul'
    from pilot.facilities f cross join generate_series(0,6) d cross join generate_series(8,22) h
    on conflict do nothing`)
  await db.query(`update pilot.slots set published = true where starts_at > now()`)
  const { rows: freeSlots } = await db.query(`select s.id, s.starts_at, f.price from pilot.slots s join pilot.facilities f on f.id = s.facility
    where s.starts_at > now() + interval '2 hours' and s.starts_at < now() + interval '6 days 20 hours'
      and not exists(select 1 from pilot.reservations r where r.slot = s.id and r.status = 'confirmed')
    order by random()`)

  // Bookings: about four in ten hours, spread over everyone; the main account gets a few of its own.
  const bookings = []
  for (const [index, slot] of freeSlots.entries()) {
    if (!chance(.4) && index > 3) continue
    const student = index < 3 ? main : index < 5 ? second : pick(students)
    const id = await attempt('rezervasyon', () => action(student, 'reserve', { id: slot.id, price: slot.price }))
    if (id) bookings.push({ id, student, price: slot.price, starts_at: slot.starts_at })
  }

  // Matches: half of the bookings look for players; a third ask for approval.
  const matches = []
  for (const booking of bookings) {
    if (!chance(.5) && booking.student !== main) continue
    const capacity = 1 + Math.floor(random() * 6)
    const price = Math.min(Math.floor((booking.price + 500 * capacity) / capacity), Math.ceil(booking.price / (capacity + 1) / 100) * 100 + 500)
    const description = Array.from(new Set([pick(notes), chance(.5) ? pick(notes) : null].filter(Boolean))).join(' · ')
    const id = await attempt('maç', () => action(booking.student, 'create_listing', {
      id: booking.id, capacity, price, description, approval: chance(.33),
    }))
    if (id) matches.push({ id, owner: booking.student, capacity })
  }

  // Joining: random students try to join; the main account joins and asks to join several matches.
  const requests = []
  for (const match of matches) {
    const tries = Math.floor(random() * (match.capacity + 2))
    for (let index = 0; index < tries; index++) {
      const student = pick(everyone.filter(id => id !== match.owner))
      const id = await attempt('katılım', () => action(student, 'apply', { id: match.id }))
      if (id) requests.push({ id, match, student })
    }
  }
  for (const match of matches.filter(item => item.owner !== main).slice(0, 8)) {
    const id = await attempt('katılım (ana hesap)', () => action(main, 'apply', { id: match.id }))
    if (id) requests.push({ id, match, student: main })
  }
  // Owners answer about half of the requests still waiting.
  const { rows: pending } = await db.query(`select a.id, r.student as owner from pilot.applications a join pilot.listings l on l.id = a.listing
    join pilot.reservations r on r.id = l.reservation where a.status = 'pending'`)
  for (const request of pending) {
    if (chance(.5)) await attempt('karar', () => action(request.owner, 'decide', { id: request.id, accepted: chance(.7) }))
  }

  // Messages between owners and players.
  const { rows: threads } = await db.query(`select a.id, a.student, r.student as owner, s.starts_at from pilot.applications a
    join pilot.listings l on l.id = a.listing join pilot.reservations r on r.id = l.reservation join pilot.slots s on s.id = r.slot
    where a.status in ('pending','accepted') and s.starts_at > now() + interval '1 hour'`)
  for (const thread of threads) {
    const count = Math.floor(random() * 4)
    for (let index = 0; index < count; index++) {
      const from = index % 2 ? thread.owner : thread.student
      const template = pick(['meet_at', 'arrive_at', 'see_you', 'at_entrance'])
      const timed = template === 'meet_at' || template === 'arrive_at'
      const at = timed ? new Date(Date.parse(thread.starts_at) - 15 * 60_000).toISOString() : null
      await attempt('mesaj', () => as(from, 'select public.pilot_send_team_message($1,$2,$3,$4)', [thread.id, template, at, randomUUID()]))
    }
  }

  // Followed hours: students follow booked hours to hear when they free up.
  const { rows: booked } = await db.query(`select s.id from pilot.slots s join pilot.reservations r on r.slot = s.id
    where r.status = 'confirmed' and s.starts_at > now() order by random() limit 120`)
  for (const slot of booked) {
    await attempt('takip', () => db.query('insert into pilot.slot_watches(student,slot) values ($1,$2) on conflict do nothing', [pick(everyone), slot.id]))
  }

  // Businesses and offers around the campus.
  const { rows: [operator] } = await db.query("select id from pilot.profiles where role = 'staff' limit 1")
  for (const [index, [name, category]] of businesses.entries()) {
    const longitude = 34.515 + random() * .03
    const latitude = 36.776 + random() * .016
    const { rows: [business] } = await db.query(`insert into pilot.partner_businesses(name,category,address,longitude,latitude)
      values ($1,$2,$3,$4,$5) returning id`, [name, category, `Çiftlikköy Kampüsü · örnek konum ${index + 1}`, longitude, latitude])
    for (let count = 0; count < 1 + Math.floor(random() * 3); count++) {
      const title = pick(offers[category])
      const starts = chance(.85) ? '-1 day' : '+2 days'
      const { rows: [campaign] } = await db.query(`insert into pilot.campus_campaigns(business,title,description,terms,code,starts_at,ends_at,published)
        values ($1,$2,$3,$4,$5, now() + $6::interval, now() + $7::interval, true) returning id`,
      [business.id, title, `${name}: ${title.toLocaleLowerCase('tr')}. Örnek kampanya.`,
        'Örnek kampanya · Öğrenci kartını göster. Kişi başı bir kez.', chance(.5) ? `KAMPUS-${index}${count}` : null,
        starts, `${3 + Math.floor(random() * 40)} days`])
      if (chance(.2)) await attempt('sponsorlu', () => db.query(`insert into pilot.campaign_placements(campaign,starts_at,ends_at,amount,payment_reference,confirmed_by)
        select id, starts_at, ends_at, 25000, $2, $3 from pilot.campus_campaigns where id = $1`, [campaign.id, `KALABALIK-${randomUUID().slice(0, 8)}`, operator.id]))
    }
  }
  console.log(`Yoğun veri hazır: ${everyone.length} öğrenci, ${allFacilities.length} tesis, ${bookings.length} rezervasyon, ${matches.length} maç.`)
  console.table(Object.entries(tally).map(([what, count]) => ({ what, count })))
} finally {
  await db.end()
}
