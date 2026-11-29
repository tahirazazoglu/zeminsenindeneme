import { writeFile } from 'node:fs/promises'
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
const accounts = [
  ['ogrenci1@example.com', 'Deniz Y.', 'student'],
  ['ogrenci2@example.com', 'Ece A.', 'student'],
  ['gorevli@example.com', 'Tesis Görevlisi', 'staff'],
  ['kasa@example.com', 'Örnek İşletme Kasası', 'staff'],
]
const football = '10000000-0000-4000-8000-000000000001'
const tennis = '10000000-0000-4000-8000-000000000002'
const db = new Client({ connectionString: config.DB_URL })
await db.connect()

try {
  const existing = new Map()
  for (let page = 1; ; page++) {
    const { data, error } = await auth.listUsers({ page, perPage: 100 })
    if (error) throw error
    for (const account of data.users) existing.set(account.email, account.id)
    if (data.users.length < 100) break
  }

  const provisioned = []
  for (const [email, name, role] of accounts) {
    let id = existing.get(email)
    if (!id) {
      const { data, error } = await auth.createUser({ email, email_confirm: true })
      if (error) throw error
      id = data.user.id
    }
    provisioned.push({ id, email, name, role })
  }

  await db.query('begin')
  await db.query(`insert into pilot.facilities as f(id,name,sport,price,campus_map_key) values
    ($1,'Vadi Halı Saha','Halı saha',60000,'vadi-football'),
    ($2,'Vadi Tenis Kortları','Tenis',20000,'vadi-tennis')
    on conflict (id) do update
    set name = excluded.name, campus_map_key = excluded.campus_map_key
    where (f.id = $1 and f.name = 'Çiftlikköy Halı Saha')
       or (f.id = $2 and f.name = 'Kapalı Tenis Kortu')`, [football, tennis])

  for (const { id, email, name, role } of provisioned) {
    await db.query('insert into pilot.profiles(id,name,role) values ($1,$2,$3) on conflict do nothing', [id, name, role])
    if (email === 'gorevli@example.com') {
      await db.query('insert into pilot.offer_operators values ($1) on conflict do nothing', [id])
      await db.query('insert into pilot.staff_facilities values ($1,$2) on conflict do nothing', [id, football])
    } else if (role === 'student') {
      await db.query(`insert into pilot.ledger(member,kind,reference,amount)
        values ($1,'initial_credit',$1,100000) on conflict do nothing`, [id])
    }
  }

  await db.query(`insert into pilot.slots(facility,starts_at)
    select f.id, (date_trunc('day', now() at time zone 'Europe/Istanbul') + d * interval '1 day'
      + h * interval '1 hour') at time zone 'Europe/Istanbul'
    from pilot.facilities f cross join generate_series(1,3) d cross join generate_series(18,21) h
    where f.id in ($1,$2) on conflict do nothing`, [football, tennis])
  await db.query(`insert into pilot.partner_businesses(id,name,category,address,longitude,latitude) values
    ('60000000-0000-4000-8000-000000000001','Örnek Kampüs Büfe','food','Çiftlikköy Kampüsü · örnek konum',34.531,36.786),
    ('60000000-0000-4000-8000-000000000002','Örnek Kırtasiye','study','Üniversite Caddesi · örnek konum',34.536,36.781),
    ('60000000-0000-4000-8000-000000000003','Örnek Spor Mağazası','sports','Çiftlikköy · örnek konum',34.538,36.783)
    on conflict do nothing`)
  await db.query(`insert into pilot.campus_campaigns(id,business,title,description,terms,code,starts_at,ends_at,published) values
    ('61000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','Menünün yanında çay ikramı',
      'Öğrenci menüsüyle birlikte bir bardak çay ikramı.','Örnek kampanya · Öğrenci kartını ve kodu siparişte göster. Kişi başı bir ikram.','ORNEK-CAY',
      now() - interval '1 day',now() + interval '30 days',true),
    ('61000000-0000-4000-8000-000000000002','60000000-0000-4000-8000-000000000002','10 sayfa siyah-beyaz çıktı',
      'Öğrenciler için ayda bir örnek çıktı hakkı.','Örnek kampanya · Öğrenci kartını kasada göster.',null,
      now() - interval '1 day',now() + interval '30 days',true)
    on conflict do nothing`)
  await db.query(`insert into pilot.campaign_placements(campaign,starts_at,ends_at,amount,payment_reference,confirmed_by)
    select c.id, c.starts_at, c.ends_at, 35000, 'YEREL-DEMO-001', $1
    from pilot.campus_campaigns c where c.id = '61000000-0000-4000-8000-000000000001'
    on conflict (payment_reference) do nothing`, [provisioned.find(item => item.role === 'staff').id])
  await db.query(`insert into pilot.business_cashiers(business,member)
    values ('60000000-0000-4000-8000-000000000001',$1) on conflict do nothing`,
    [provisioned.find(item => item.email === 'kasa@example.com').id])
  await db.query(`update pilot.campus_campaigns set verified_redemption = true
    where id = '61000000-0000-4000-8000-000000000001'`)
  await db.query('commit')
} catch (error) {
  await db.query('rollback')
  throw error
} finally {
  await db.end()
}

const key = config.PUBLISHABLE_KEY ?? config.ANON_KEY
for (const [file, prefix] of [['apps/mobile/.env.local', 'EXPO_PUBLIC'], ['apps/staff/.env.local', 'NEXT_PUBLIC']]) {
  try {
    await writeFile(file, `${prefix}_SUPABASE_URL=${config.API_URL}\n${prefix}_SUPABASE_KEY=${key}\n`, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    console.log(`${file} zaten mevcut ve korundu.`)
  }
}
console.log('Yerel test hesapları, tesis saatleri ve örnek kampanyalar hazır.')
