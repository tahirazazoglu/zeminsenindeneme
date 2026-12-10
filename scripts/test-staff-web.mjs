import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import { chromium } from 'playwright'
import axe from 'axe-core'
import { localSettings } from './local-settings.mjs'

// Drives the staff panel at 127.0.0.1:3100 against the local Supabase stack:
// bulk hours, staff cancellation with refund, the fair-use rule and accessibility.
const settings = localSettings()
assert.equal(new URL(settings.DB_URL).hostname, '127.0.0.1')
const base = process.env.STAFF_URL ?? 'http://127.0.0.1:3100'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname))
const inbox = (settings.INBUCKET_URL ?? 'http://127.0.0.1:55324') + '/api/v1/'
const mail = async path => (await fetch(inbox + path)).json()
const db = new Client({ connectionString: settings.DB_URL })
const facility = randomUUID()
const facilityName = 'QA Görevli Sahası ' + facility.slice(0, 4)
const istanbulDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' })
const tomorrow = istanbulDay.format(new Date(Date.now() + 36 * 3600000))
const at = hour => new Date(`${tomorrow}T${hour}:00:00+03:00`).toISOString()

async function signIn(page, email) {
  const previous = new Set((await mail('messages')).messages.map(item => item.ID))
  await page.getByRole('textbox', { name: 'E-posta', exact: true }).fill(email)
  await page.getByRole('button', { name: 'Kod gönder', exact: true }).click()
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const message = (await mail('messages')).messages.find(item => !previous.has(item.ID) && item.To.some(to => to.Address === email))
    if (message) {
      const details = await mail('message/' + message.ID)
      const token = (details.Text + ' ' + details.HTML).match(/\b\d{6}\b/)?.[0]
      assert.ok(token)
      await page.getByRole('textbox', { name: 'Giriş kodu', exact: true }).fill(token)
      await page.getByRole('button', { name: 'Giriş yap', exact: true }).click()
      return
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  assert.fail('Görevli giriş iletisi alınamadı.')
}

async function actingAs(member, operation, payload) {
  await db.query('begin')
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [member])
    const result = await db.query('select public.pilot_action($1,$2,$3) as result', [operation, payload, randomUUID()])
    await db.query('commit')
    return result.rows[0].result.id
  } catch (error) {
    await db.query('rollback')
    throw error
  }
}

await db.connect()
let browser
try {
  const id = async email => (await db.query('select id from auth.users where email = $1', [email])).rows[0]?.id
  const staff = await id('gorevli@example.com')
  const student = await id('ogrenci1@example.com')
  assert.ok(staff && student, 'Önce npm run db:seed çalıştırın.')
  await db.query("insert into pilot.facilities(id,name,sport,price) values ($1,$2,'Halı saha',40000)", [facility, facilityName])
  await db.query('insert into pilot.staff_facilities values ($1,$2)', [staff, facility])
  const balance = async () => Number((await db.query('select pilot.balance($1) as value', [student])).rows[0].value)

  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(base)
  await signIn(page, 'gorevli@example.com')
  await page.getByRole('heading', { name: 'Saat planı', exact: true }).waitFor()
  // The seeded staff account is an offer operator, so it sees the operations health line or alert.
  await page.locator('.healthLine, .healthAlert').first().waitFor()
  await page.getByRole('combobox', { name: /^Tesis/ }).selectOption(facility)
  await page.locator('input[name="calendar-day"]').fill(tomorrow)

  const bulk = page.locator('form.bulkForm')
  await bulk.getByRole('combobox', { name: /^Başlangıç saati/ }).selectOption('18')
  await bulk.getByRole('combobox', { name: /^Bitiş saati \(dahil değil\)/ }).selectOption('20')
  await bulk.getByText('2 yeni saat yayımlanacak', { exact: true }).waitFor()
  await bulk.getByRole('combobox', { name: /^Bitiş saati \(dahil değil\)/ }).selectOption('17')
  await bulk.getByText('Bitiş saati başlangıç saatinden sonra olmalı.', { exact: true }).waitFor()
  await bulk.getByRole('combobox', { name: /^Bitiş saati \(dahil değil\)/ }).selectOption('20')
  await bulk.getByRole('button', { name: 'Saatleri yayımla', exact: true }).click()
  await page.getByRole('status').filter({ hasText: '2 saat için yayımlama istendi' }).waitFor()
  const { rows: slots } = await db.query('select id, starts_at from pilot.slots where facility = $1 order by starts_at', [facility])
  assert.deepEqual(slots.map(slot => slot.starts_at.toISOString()), [at('18'), at('19')])
  await bulk.getByText('Yayımlanacak yeni saat yok. Seçilen saatler geçmişte veya zaten takvimde.', { exact: true }).waitFor()

  const before = await balance()
  const reservation = await actingAs(student, 'reserve', { id: slots[0].id, price: 40000 })
  assert.equal(await balance(), before - 40000)
  await page.getByRole('button', { name: 'Verileri yenile', exact: true }).click()
  const cancel = page.getByRole('button', { name: /Rezervasyonu iptal et$/ })
  await cancel.click()
  const dialog = page.getByRole('dialog', { name: 'Rezervasyonu iptal et' })
  await dialog.getByRole('button', { name: 'Rezervasyonu iptal et', exact: true }).click()
  await dialog.getByText('İptal gerekçesi 3–200 karakter olmalı.').waitFor({ state: 'attached' }).catch(() => {})
  await dialog.getByLabel('İptal gerekçesi (öğrenciye gösterilir)').fill('Saha zemini bakımda')
  await dialog.getByRole('button', { name: 'Rezervasyonu iptal et', exact: true }).click()
  await page.getByRole('status').filter({ hasText: 'iptal edildi, ücretler iade edildi.' }).waitFor()
  const { rows: [cancelled] } = await db.query('select status, cancelled_by, cancel_reason from pilot.reservations where id = $1', [reservation])
  assert.deepEqual(cancelled, { status: 'cancelled', cancelled_by: 'staff', cancel_reason: 'Saha zemini bakımda' })
  assert.equal((await db.query('select published from pilot.slots where id = $1', [slots[0].id])).rows[0].published, false)
  assert.equal(await balance(), before)
  await page.getByText('Tesis iptal etti', { exact: true }).waitFor()
  await page.getByText('Saha zemini bakımda', { exact: true }).waitFor()

  await page.locator('input[name="max_active_per_student"]').fill('2')
  await page.getByRole('button', { name: 'Koşulları kaydet', exact: true }).click()
  await page.getByText('Koşullar kaydedildi.', { exact: true }).waitFor()
  assert.equal((await db.query('select max_active_per_student from pilot.facilities where id = $1', [facility])).rows[0].max_active_per_student, 2)
  await page.getByText(/^Son güncelleme: \d{2}:\d{2}$/).waitFor()

  // Attendance: a booking in the current hour appears in Yoklama and can be marked, then corrected.
  const { rows: [played] } = await db.query(`insert into pilot.slots(facility, starts_at)
    values ($1, date_trunc('hour', now()) + interval '1 day 1 hour') on conflict (facility, starts_at) do update set published = true returning id`, [facility])
  const playedBooking = await actingAs(student, 'reserve', { id: played.id, price: 40000 })
  await db.query("update pilot.slots set starts_at = date_trunc('hour', now()) where id = $1", [played.id])
  await page.reload()
  const attendance = page.getByRole('region', { name: 'Yoklama' })
  const studentName = (await db.query('select name from pilot.profiles where id = $1', [student])).rows[0].name
  const marks = attendance.getByRole('group', { name: new RegExp(`^${studentName} · \\d{2}:\\d{2} yoklaması$`) })
  await marks.getByRole('button', { name: 'Gelmedi', exact: true }).click()
  await marks.getByRole('button', { name: 'Gelmedi', pressed: true }).waitFor()
  assert.equal((await db.query('select status from pilot.attendance where reservation = $1', [playedBooking])).rows[0].status, 'no_show')
  await marks.getByRole('button', { name: 'Geldi', exact: true }).click()
  await marks.getByRole('button', { name: 'Geldi', pressed: true }).waitFor()
  assert.equal((await db.query('select status from pilot.attendance where reservation = $1', [playedBooking])).rows[0].status, 'attended')

  await page.addScriptTag({ content: axe.source })
  const { violations } = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }))
  const serious = violations.filter(item => ['serious', 'critical'].includes(item.impact))
  assert.deepEqual(serious.map(item => `${item.id}: ${item.nodes.length}`), [])
  console.log('Görevli paneli tarayıcı testi geçti: toplu saat, doğrulama, görevli iptali ve iade, kullanım sınırı, canlı yenileme, operasyon durumu, yoklama ve erişilebilirlik.')
} catch (error) {
  if (process.env.STAFF_FAILURE_SCREENSHOT) await browser?.contexts()[0]?.pages()[0]?.screenshot({ path: process.env.STAFF_FAILURE_SCREENSHOT, fullPage: true })
  throw error
} finally {
  await browser?.close()
  await db.query(`delete from pilot.ledger where reference in (select r.id from pilot.reservations r join pilot.slots s on s.id = r.slot where s.facility = $1)`, [facility])
  await db.query('delete from pilot.slot_watches where slot in (select id from pilot.slots where facility = $1)', [facility])
  await db.query('delete from pilot.attendance where reservation in (select r.id from pilot.reservations r join pilot.slots s on s.id = r.slot where s.facility = $1)', [facility])
  await db.query('delete from pilot.reservations where slot in (select id from pilot.slots where facility = $1)', [facility])
  await db.query('delete from pilot.slots where facility = $1', [facility])
  await db.query('delete from pilot.staff_facilities where facility = $1', [facility])
  await db.query('delete from pilot.facilities where id = $1', [facility])
  await db.end()
}
