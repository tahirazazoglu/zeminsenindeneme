import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { Client } from 'pg'
import { chromium } from 'playwright'
import axe from 'axe-core'
import { localSettings } from './local-settings.mjs'

const settings = localSettings()
assert.equal(new URL(settings.DB_URL).hostname, '127.0.0.1')
assert.equal(new URL(settings.API_URL).hostname, '127.0.0.1')
const base = 'http://127.0.0.1:8081'
const inbox = (settings.INBUCKET_URL ?? 'http://127.0.0.1:55324') + '/api/v1/'
const db = new Client({ connectionString: settings.DB_URL })
const fixtures = [
  { facility: randomUUID(), slot: randomUUID(), name: 'QA Halı Saha', sport: 'Halı saha', listing: 'QA erken halı saha', after: 30 },
  { facility: randomUUID(), slot: randomUUID(), name: 'QA Tenis Kortu', sport: 'Tenis', listing: 'QA sonraki tenis', after: 55 },
]
const alternatives = [2, -1, 1, 4].map(offset => ({ id: randomUUID(), offset, startsAt: null }))
const mail = async path => (await fetch(inbox + path)).json()
const duration = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const calendarStamp = value => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

async function signIn(page) {
  const student = 'ogrenci2@example.com'
  const previous = new Set((await mail('messages')).messages.map(item => item.ID))
  await page.getByRole('textbox', { name: 'Davetli e-posta', exact: true }).fill(student)
  await page.getByRole('button', { name: 'Kod gönder', exact: true }).click()
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const message = (await mail('messages')).messages.find(item => !previous.has(item.ID) && item.To.some(to => to.Address === student))
    if (message) {
      const details = await mail('message/' + message.ID)
      const token = (details.Text + ' ' + details.HTML).match(/\b\d{6}\b/)?.[0]
      assert.ok(token)
      await page.getByRole('textbox', { name: '6 haneli giriş kodu', exact: true }).fill(token)
      await page.getByRole('button', { name: 'Giriş yap', exact: true }).click()
      return
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  assert.fail('Yerel örnek hesabın giriş iletisi alınamadı.')
}

async function actingAs(student, operation, payload) {
  await db.query('begin')
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [student])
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
let viewer
let originalPreferences
let populated = false
let teamApplication
try {
  const { rows: users } = await db.query(`select id from auth.users
    where email in ('ogrenci1@example.com', 'ogrenci2@example.com') order by email`)
  assert.equal(users.length, 2, 'Yerel örnek hesapları ekleyin.')
  const [owner, student] = users
  viewer = student.id
  originalPreferences = (await db.query('select sports from pilot.student_details where member=$1', [viewer])).rows[0]
  await db.query('begin')
  try {
    // On a busy local stack the viewer may already play at a fixture's hour; move the fixture to a free one.
    const { rows: busy } = await db.query(`select s.starts_at from pilot.reservations r join pilot.slots s on s.id = r.slot
      where r.student = $1 and r.status = 'confirmed'
      union select s.starts_at from pilot.applications a join pilot.listings l on l.id = a.listing
        join pilot.reservations r on r.id = l.reservation join pilot.slots s on s.id = r.slot
      where a.student = $1 and a.status in ('pending','accepted')`, [viewer])
    const busyHours = new Set(busy.map(row => Math.floor(row.starts_at.getTime() / 3_600_000)))
    const thisHour = Math.floor(Date.now() / 3_600_000)
    let previous = 0
    for (const item of fixtures) {
      item.after = Math.max(item.after, previous + 1)
      while (busyHours.has(thisHour + item.after)) item.after += 1
      previous = item.after
    }
    for (const item of fixtures) {
      await db.query('insert into pilot.facilities(id,name,sport,price) values($1,$2,$3,500)', [item.facility,item.name,item.sport])
      item.startsAt = (await db.query(`insert into pilot.slots(id,facility,starts_at)
        values($1,$2,date_trunc('hour',now())+$3 * interval '1 hour') returning starts_at`,
      [item.slot,item.facility,item.after])).rows[0].starts_at
    }
    await db.query(`insert into pilot.student_details(member,sports) values($1,array['tennis'])
      on conflict(member) do update set sports=excluded.sports`, [viewer])
    await db.query('commit')
    populated = true
  } catch (error) {
    await db.query('rollback')
    throw error
  }
  for (const item of fixtures) {
    item.reservation = await actingAs(owner.id, 'reserve', { id: item.slot, price: 500 })
    item.listingId = await actingAs(owner.id, 'create_listing', {
      id: item.reservation, description: item.listing, capacity: 1, price: 500, approval: item === fixtures[0],
    })
  }

  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const nav = page.getByRole('tablist', { name: 'Öğrenci menüsü' })
  const network = nav.getByRole('tab', { name: /^Maçlar(?:, .*okunmamış mesaj)?$/ })
  // Booking opens in a sheet over the map instead of a separate tab.
  const openBooking = async () => {
    await nav.getByRole('tab', { name: /^Harita(?:, .*yeni boş saat)?$/ }).click()
    await page.getByRole('button', { name: 'Boş saat bul', exact: true }).click()
    await page.getByRole('dialog', { name: 'Saat ayırt', exact: true }).waitFor()
  }
  await page.goto(base)
  const home = nav.getByRole('tab', { name: 'Harita', exact: true })
  const skip = page.getByRole('link', { name: 'İçeriğe geç', exact: true })
  await home.waitFor()
  await page.keyboard.press('Tab')
  assert.equal(await skip.evaluate(element => element === document.activeElement), true)
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => document.activeElement?.matches('main,[role="main"]')), true)
  assert.equal(await nav.getByRole('tab').and(page.locator('[tabindex="0"]')).count(), 1)
  await home.focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await network.evaluate(element => element === document.activeElement), true)
  assert.equal(await home.getAttribute('aria-selected'), 'true')
  // Fully zoomed out on a portrait phone the map must still pan up and down, not only sideways.
  await page.getByRole('radio', { name: /^2D/ }).click()
  for (let step = 0; step < 10; step += 1) await page.getByRole('button', { name: 'Uzaklaştır', exact: true }).click()
  await page.waitForTimeout(1200)
  const mapFrame = page.frames().find(frame => frame !== page.mainFrame())
  const mapPin = () => mapFrame.locator('.map-point').first().boundingBox()
  const pinBefore = await mapPin()
  await page.mouse.move(200, 600); await page.mouse.down(); await page.mouse.move(200, 720, { steps: 15 }); await page.mouse.up()
  await page.waitForTimeout(800)
  assert.ok((await mapPin()).y - pinBefore.y > 15, 'En uzak görünümde harita dikey kaydırılabilmeli.')
  await page.getByRole('radio', { name: /^3D/ }).click()
  await page.getByRole('button', { name: 'Kampüsün tamamını göster', exact: true }).click()
  await page.setViewportSize({ width: 320, height: 844 })
  const mapShortcuts = page.getByRole('group', { name: 'Harita kısayolları', exact: true })
  await mapShortcuts.waitFor()
  const shortcutButtons = mapShortcuts.getByRole('button')
  assert.equal(await shortcutButtons.count(), 3)
  assert.equal(await shortcutButtons.evaluateAll(buttons => {
    const bounds = buttons.map(button => button.getBoundingClientRect())
    return bounds.every(box => box.top === bounds[0].top && box.width >= 44 && box.height >= 44)
      && buttons.every(button => {
        const label = button.lastElementChild
        return !!button.getAttribute('aria-label') && !!label?.textContent && label.scrollWidth <= label.clientWidth
      })
  }), true, 'Harita kısayolları dar ekranda tek satırda, erişilebilir ve kesilmeyen etiketli olmalı.')
  const mapDirectory = mapShortcuts.getByRole('button', { name: 'Tesisler · 7', exact: true })
  await mapDirectory.click()
  await page.getByRole('heading', { name: 'Spor tesisleri', exact: true }).waitFor()
  await mapDirectory.click()
  assert.equal(await mapDirectory.getAttribute('aria-expanded'), 'false')
  const bottomTabs = nav.getByRole('tab')
  assert.equal(await bottomTabs.count(), 4)
  assert.equal(await bottomTabs.evaluateAll(tabs => tabs.every(tab => {
    const { width, height } = tab.getBoundingClientRect()
    return !!tab.getAttribute('aria-label') && tab.children.length === 1 && width >= 44 && height >= 44
  })), true, 'Alt menüde etiket görünmemeli ve dokunma alanları korunmalı.')
  await page.setViewportSize({ width: 390, height: 844 })
  await network.click()
  await page.getByRole('textbox', { name: 'Davetli e-posta', exact: true }).waitFor()
  const tennis = fixtures[1]
  const listingLink = new URL('/?ilan=' + tennis.listingId, base).href
  await page.goto(listingLink)
  await page.getByRole('textbox', { name: 'Davetli e-posta', exact: true }).waitFor()
  assert.equal(await page.getByText(tennis.listing, { exact: true }).count(), 0)
  await signIn(page)
  const listingBack = page.getByRole('button', { name: 'Tüm maçlar', exact: true })
  await listingBack.waitFor()
  await page.getByText(tennis.listing, { exact: true }).waitFor()
  assert.equal(await page.getByText(fixtures[0].listing, { exact: true }).count(), 0)
  // A match without approval is joined directly.
  await page.getByRole('button', { name: 'Katıl', exact: true }).waitFor()
  await page.reload()
  await listingBack.waitFor()
  await page.setViewportSize({ width: 320, height: 760 })
  // Everything about a match opens in a sheet over the list.
  const matchCard = name => page.getByRole('button', { name: new RegExp('^' + name + ', ') })
  await matchCard(tennis.name).click()
  const tennisSheet = page.getByRole('dialog', { name: tennis.name + ' maçı', exact: true })
  const shareListing = tennisSheet.getByRole('button', { name: 'Paylaş', exact: true })
  await shareListing.waitFor()
  assert.equal(await tennisSheet.getByRole('button', { name: 'Konum', exact: true }).count(), 0)
  const shareBounds = await shareListing.boundingBox()
  assert.ok(shareBounds?.width >= 44 && shareBounds.height >= 44)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await shareListing.click()
  await page.getByRole('status').filter({ hasText: 'Bağlantı kopyalandı.' }).waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), listingLink)
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }))
  await shareListing.click()
  assert.equal(await page.getByRole('textbox', { name: 'Maç bağlantısı', exact: true }).inputValue(), listingLink)
  await page.evaluate(() => Reflect.deleteProperty(navigator, 'clipboard'))
  if (process.env.LISTING_SHARE_SCREENSHOT) await page.screenshot({ path: process.env.LISTING_SHARE_SCREENSHOT })
  await tennisSheet.getByRole('button', { name: 'Kapat', exact: true }).click()
  assert.equal(await page.getByRole('dialog').count(), 0)
  await page.setViewportSize({ width: 390, height: 844 })
  await listingBack.click()
  // Open matches come a page at a time, soonest first: page until both fixtures are listed.
  const more = page.getByRole('button', { name: /^Daha fazla maç göster/ })
  await listingBack.waitFor({ state: 'detached' })
  while (await page.getByText('QA sonraki tenis', { exact: true }).count() === 0 && await more.count()) await more.click()
  await page.getByText('QA sonraki tenis', { exact: true }).waitFor()
  await page.getByText('QA erken halı saha', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.has('ilan'), false)
  const order = await page.getByText(/^QA (erken|sonraki)/).allTextContents()
  assert.deepEqual(order, ['QA erken halı saha', 'QA sonraki tenis'])
  // "Oyuncu bul" is a labelled floating action within thumb reach: lower part of the screen, at least 48 px tall.
  const findPlayers = page.getByRole('button', { name: 'Oyuncu bul', exact: true })
  const findBounds = await findPlayers.boundingBox()
  assert.ok(findBounds && findBounds.y > 844 * .6 && findBounds.height >= 48, 'Oyuncu bul başparmakla ulaşılabilir olmalı.')
  // Pressing it opens the reservation picker or the form in a sheet, and closing returns to the list.
  await findPlayers.click()
  const playersSheet = page.getByRole('dialog', { name: 'Oyuncu bul', exact: true })
  await playersSheet.waitFor()
  await playersSheet.getByRole('button', { name: 'Kapat', exact: true }).click()
  await findPlayers.waitFor()
  assert.deepEqual(pageErrors, [])
  await page.setViewportSize({ width: 320, height: 760 })
  const footballFilter = page.getByRole('group', { name: 'Maç filtreleri', exact: true }).getByRole('button', { name: 'Halı saha', exact: true })
  await footballFilter.click()
  assert.equal(await footballFilter.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByText(tennis.listing, { exact: true }).count(), 0)
  while (await page.getByText(fixtures[0].listing, { exact: true }).count() === 0 && await more.count()) await more.click()
  await page.getByText(fixtures[0].listing, { exact: true }).waitFor()
  assert.equal(await page.getByText(tennis.listing, { exact: true }).count(), 0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  if (process.env.NETWORK_FILTER_SCREENSHOT) await page.screenshot({ path: process.env.NETWORK_FILTER_SCREENSHOT })
  await footballFilter.click()
  while (await page.getByText('QA sonraki tenis', { exact: true }).count() === 0 && await more.count()) await more.click()
  assert.deepEqual(await page.getByText(/^QA (erken|sonraki)/).allTextContents(), order)
  await page.setViewportSize({ width: 390, height: 844 })

  const mapped = await context.newPage()
  await mapped.setViewportSize({ width: 320, height: 760 })
  await mapped.route('**/rpc/pilot_dashboard', async route => {
    const response = await route.fetch()
    const dashboard = await response.json()
    dashboard.facilities.find(facility => facility.id === fixtures[0].facility).campus_map_key = 'vadi-football'
    await route.fulfill({ response, json: dashboard })
  })
  const mappedUrl = new URL('/?ilan=' + fixtures[0].listingId, base).href
  await mapped.goto(mappedUrl)
  const openTeam = () => mapped.getByRole('button', { name: new RegExp('^' + fixtures[0].name + ', ') }).click()
  const teamSheet = mapped.getByRole('dialog', { name: fixtures[0].name + ' maçı', exact: true })
  await openTeam()
  const pin = teamSheet.getByRole('button', { name: 'Konum', exact: true })
  await pin.click()
  await mapped.frameLocator('iframe').getByRole('button', { name: 'Vadi Halı Saha', exact: true })
    .and(mapped.frameLocator('iframe').locator('[aria-pressed="true"]')).waitFor()
  const mappedNav = mapped.getByRole('tablist', { name: 'Öğrenci menüsü' })
  await mappedNav.getByRole('tab', { name: 'Harita', exact: true }).and(mapped.locator('[aria-selected="true"]')).waitFor()
  if (process.env.LISTING_MAP_SCREENSHOT) await mapped.screenshot({ path: process.env.LISTING_MAP_SCREENSHOT })
  // Returning from the map brings back the match sheet the student left from.
  await mapped.getByRole('button', { name: 'Maça dön', exact: true }).click()
  await pin.waitFor()
  assert.equal(mapped.url(), mappedUrl)
  await pin.click()
  await mappedNav.getByRole('tab', { name: /^Maçlar/ }).click()
  await pin.waitFor()
  assert.equal(mapped.url(), mappedUrl)
  const teamCalendar = teamSheet.getByRole('button', { name: 'Takvime ekle', exact: true })
  assert.equal(await teamCalendar.count(), 0)
  const team = fixtures[0]
  // This match asks for approval: the request waits until the owner accepts it.
  teamApplication = await actingAs(viewer, 'apply', { id: team.listingId, price: 500 })
  await mapped.reload()
  await openTeam()
  await teamSheet.getByText('Onay bekliyor', { exact: true }).waitFor()
  assert.equal(await teamCalendar.count(), 0)
  await actingAs(owner.id, 'decide', { id: teamApplication, accepted: true })
  await mapped.reload()
  await openTeam()
  await teamSheet.getByText('Maçtasın', { exact: true }).waitFor()
  const teamFilePromise = mapped.waitForEvent('download')
  await teamCalendar.click()
  const teamFile = await teamFilePromise
  assert.equal(teamFile.suggestedFilename(), 'zemin-senin-takim-etkinligi.ics')
  const teamEvent = (await readFile(await teamFile.path(), 'utf8')).replace(/\r\n /g, '')
  assert.ok(teamEvent.includes('UID:team-' + team.listingId + '@zeminsenin.app\r\n'))
  assert.ok(teamEvent.includes('DTSTART:' + calendarStamp(team.startsAt) + '\r\n'))
  assert.ok(teamEvent.includes('DTEND:' + calendarStamp(Date.parse(team.startsAt) + 3_600_000) + '\r\n'))
  assert.ok(teamEvent.includes('LOCATION:' + team.name + '\\, Mersin Üniversitesi Çiftlikköy Kampüsü\r\n'))
  await mapped.getByText('Takvim dosyası hazır.', { exact: true }).waitFor()
  if (process.env.TEAM_CALENDAR_SCREENSHOT) await mapped.screenshot({ path: process.env.TEAM_CALENDAR_SCREENSHOT })
  await actingAs(owner.id, 'cancel', { id: team.reservation })
  await mapped.reload()
  await mapped.getByRole('heading', { name: 'Bu maç artık açık değil', exact: true }).waitFor()
  await mapped.close()

  await openBooking()
  await page.getByRole('button', { name: 'Rezervasyon yapılabilen tüm tesisleri gör', exact: true }).click()
  await page.getByRole('radio', { name: 'QA Tenis Kortu', exact: true }).click()
  const hour = duration.format(tennis.startsAt)
  const following = page.getByRole('button', { name: new RegExp('^' + hour + '.*Boşalınca haber ver$') })
  await following.click()
  await page.getByRole('button', { name: new RegExp('^' + hour + '.*takibi kapat$') }).waitFor()

  await page.addScriptTag({ content: axe.source })
  const scan = () => page.evaluate(async () => (await window.axe.run({
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'],
  })).violations.map(issue => ({ id: issue.id, nodes: issue.nodes.map(node => node.target) })))
  assert.deepEqual(await scan(), [])
  await actingAs(owner.id, 'cancel', { id: tennis.reservation })
  const expiredListing = await page.context().newPage()
  await expiredListing.goto(listingLink)
  await expiredListing.getByRole('heading', { name: 'Bu maç artık açık değil', exact: true }).waitFor()
  assert.equal(await expiredListing.getByRole('button', { name: 'Katıl', exact: true }).count(), 0)
  await expiredListing.close()
  await page.getByRole('button', { name: 'Sayfayı yenile', exact: true }).focus()
  await page.keyboard.press('Enter')
  await nav.getByRole('tab', { name: 'Harita, 1 yeni boş saat', exact: true }).waitFor()
  await page.getByRole('button', { name: /Boş saat bildirimleri.*1 yeni/ }).click()
  await page.getByRole('button', { name: 'Saati aç', exact: true }).click()
  const opened = page.getByRole('button', { name: new RegExp('^' + hour + '.*boş$') })
  await page.getByRole('button', { name: 'Rezervasyonu incele', exact: true }).waitFor()
  assert.equal(await opened.getAttribute('aria-pressed'), 'true')
  await nav.getByRole('tab', { name: 'Harita', exact: true }).waitFor()
  assert.deepEqual(await scan(), [])
  assert.deepEqual(pageErrors, [])
  await opened.evaluate(element => new Promise((resolve, reject) => {
    const deadline = Date.now() + 2000
    const check = () => {
      const dock = document.querySelector('[aria-label="Rezervasyonu incele"]')
      if (dock && element.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top) resolve()
      else if (Date.now() > deadline) reject(new Error('Seçili saat rezervasyon özetinin üstünde tam görünmeli.'))
      else requestAnimationFrame(check)
    }
    check()
  }))
  if (process.env.SLOT_ALERT_SCREENSHOT) await page.screenshot({ path: process.env.SLOT_ALERT_SCREENSHOT })
  await page.setViewportSize({ width: 320, height: 760 })
  await page.getByRole('button', { name: 'Rezervasyonu incele', exact: true }).click()
  for (const option of alternatives) {
    option.startsAt = (await db.query(`insert into pilot.slots(id,facility,starts_at)
      values ($1,$2,$3::timestamptz+$4 * interval '1 hour') returning starts_at`,
    [option.id, tennis.facility, tennis.startsAt, option.offset])).rows[0].starts_at
  }
  await actingAs(owner.id, 'reserve', { id: tennis.slot, price: 500 })
  await page.route('**/rest/v1/rpc/pilot_dashboard', route => route.fulfill({
    status: 400, json: { message: 'Demo yenileme kesintisi' },
  }), { times: 1 })
  await page.getByRole('button', { name: 'Rezervasyonu onayla', exact: true }).click()
  await page.getByRole('heading', { name: 'Bu saat doldu', exact: true }).waitFor()
  const nearby = page.getByRole('group', { name: 'Yakın boş saatler', exact: true }).getByRole('button')
  await page.getByText('Boş saatler yüklenemedi.', { exact: true }).waitFor()
  assert.equal(await nearby.count(), 0)
  await page.getByRole('button', { name: 'Tekrar dene', exact: true }).click()
  await nearby.first().waitFor()
  const labels = await nearby.evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')))
  const expectedAlternatives = [-1, 1, 2].map(offset => alternatives.find(option => option.offset === offset))
  assert.equal(labels.length, expectedAlternatives.length)
  expectedAlternatives.forEach((option, index) => assert.ok(labels[index].includes(duration.format(option.startsAt))))
  if (process.env.BOOKING_RECOVERY_SCREENSHOT) await page.screenshot({ path: process.env.BOOKING_RECOVERY_SCREENSHOT })
  const replacement = expectedAlternatives[0]
  const confirm = page.getByRole('button', { name: 'Rezervasyonu onayla', exact: true })
  await nearby.first().click()
  await confirm.waitFor()
  const studentReservations = async () => (await db.query(
    'select id from pilot.reservations where student=$1 and slot=$2', [viewer, replacement.id],
  )).rows
  assert.deepEqual(await studentReservations(), [])
  await confirm.click()
  // The booking finishes where it started: the sheet offers the next steps, then Rezervasyonlar lists it.
  await page.getByText(new RegExp('^Rezervasyonun hazır: ' + tennis.name)).waitFor()
  assert.equal(await nav.getByRole('tab', { name: 'Harita', exact: true }).getAttribute('aria-selected'), 'true')
  await page.getByRole('button', { name: 'Tamam', exact: true }).click()
  assert.equal(await page.getByRole('dialog').count(), 0)
  await nav.getByRole('tab', { name: 'Rezervasyonlar', exact: true }).click()
  await page.getByRole('heading', { name: 'Rezervasyonlar', exact: true }).waitFor()
  assert.equal((await studentReservations()).length, 1)
  const ticket = page.getByRole('heading', { name: tennis.name, exact: true }).locator('xpath=../..')
  const calendarDownload = page.waitForEvent('download')
  await ticket.getByRole('button', { name: 'Takvime ekle', exact: true }).click()
  const calendarFile = await calendarDownload
  assert.equal(calendarFile.suggestedFilename(), 'zemin-senin-rezervasyon.ics')
  const calendar = (await readFile(await calendarFile.path(), 'utf8')).replace(/\r\n /g, '')
  assert.ok(calendar.includes('DTSTART:' + calendarStamp(replacement.startsAt) + '\r\n'))
  assert.ok(calendar.includes('DTEND:' + calendarStamp(Date.parse(replacement.startsAt) + 3_600_000) + '\r\n'))
  assert.ok(calendar.includes('LOCATION:' + tennis.name + '\r\n'))
  await page.getByText('Takvim dosyası hazır.', { exact: true }).waitFor()
  if (process.env.RESERVATION_CALENDAR_SCREENSHOT) await page.screenshot({ path: process.env.RESERVATION_CALENDAR_SCREENSHOT })
  await page.setViewportSize({ width: 390, height: 844 })
  await openBooking()
  const vadiTennis = page.getByRole('radio', { name: 'Vadi Tenis Kortları', exact: true })
  if (!await vadiTennis.count()) await page.getByRole('button', { name: 'Rezervasyon yapılabilen tüm tesisleri gör', exact: true }).click()
  const map = nav.getByRole('tab', { name: 'Harita', exact: true })
  await vadiTennis.click()
  await page.getByRole('button', { name: 'Konumu gör', exact: true }).click()
  const frame = page.frameLocator('iframe')
  const marker = frame.getByRole('button', { name: 'Vadi Tenis Kortları', exact: true }).and(frame.locator('[aria-pressed="true"]'))
  await marker.waitFor()
  await marker.focus()
  await page.keyboard.press('Escape')
  await marker.waitFor({ state: 'detached' })
  await frame.getByRole('button', { name: 'Vadi Tenis Kortları', exact: true }).evaluate(element => element.click())
  await marker.waitFor()
  assert.equal(await map.getAttribute('aria-selected'), 'true')
  const availability = page.getByText(/^İlk boş saat · .*\d{2}:\d{2}$/)
  await availability.waitFor()
  const advertisedTime = (await availability.textContent()).match(/\d{2}:\d{2}$/)[0]
  await page.getByRole('button', { name: 'Vadi Tenis Kortları, rota seçenekleri', exact: true }).click()
  await page.getByRole('button', { name: 'Pilot rezervasyonu', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Saatler', exact: true }).click()
  await page.getByRole('dialog', { name: 'Vadi Tenis Kortları', exact: true }).waitFor()
  assert.equal(await map.getAttribute('aria-selected'), 'true')
  await page.getByRole('button',{ name: 'İlk boş saati seç', exact: true }).click()
  await page.getByRole('button',{ name: 'Rezervasyonu incele', exact: true }).waitFor()
  const selectedTime = page.getByRole('button', { name: new RegExp('^' + advertisedTime + ' – .*boş$') })
  assert.equal(await selectedTime.getAttribute('aria-pressed'), 'true')
  const policy = page.getByRole('button', { name: 'İptal koşulu', exact: true })
  assert.equal(await policy.getAttribute('aria-expanded'), 'false')
  await policy.click()
  await page.getByText(/En geç başlangıçtan .* önce iptal edebilirsin/).waitFor()
  await page.getByRole('dialog', { name: 'Vadi Tenis Kortları', exact: true }).getByRole('button', { name: 'Kapat', exact: true }).click()
  assert.equal(await page.getByRole('dialog').count(), 0)

  await page.getByRole('button', { name: /kişisel bilgiler ve ayarlar/ }).click()
  const academics = page.getByRole('button', { name: 'Akademik bilgiler', exact: true })
  assert.equal(await academics.getAttribute('aria-expanded'), 'false')
  assert.equal(await page.getByRole('textbox', { name: 'Fakülte', exact: true }).count(), 0)
  await academics.click()
  const facultyField = page.getByRole('textbox', { name: 'Fakülte', exact: true })
  await facultyField.waitFor()
  const initialFaculty = await facultyField.inputValue()
  await facultyField.fill('Kaydedilmemiş değişiklik')
  await page.getByRole('button', { name: 'Önceki ekrana dön', exact: true }).click()
  await page.getByText('Değişiklikler kaydedilmedi', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Düzenlemeye dön', exact: true }).click()
  assert.equal(await facultyField.inputValue(), 'Kaydedilmemiş değişiklik')
  await nav.getByRole('tab', { name: 'Rezervasyonlar', exact: true }).click()
  await page.getByRole('button', { name: 'Değişiklikleri bırak', exact: true }).click()
  await page.getByRole('button', { name: /kişisel bilgiler ve ayarlar/ }).click()
  await page.getByRole('button', { name: 'Akademik bilgiler', exact: true }).click()
  assert.equal(await facultyField.inputValue(), initialFaculty)
  await page.getByRole('button', { name: 'Spor tercihleri', exact: true }).click()
  await page.getByRole('button', { name: 'Tenis', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Önceki ekrana dön', exact: true }).click()
  await nav.getByRole('tab', { name: 'Fırsatlar', exact: true }).click()
  const offersRefresh = page.waitForResponse(response => response.url().endsWith('/rpc/campus_offers') && response.ok())
  await page.mouse.move(160, 40)
  await page.mouse.wheel(0, -100)
  await offersRefresh
  const searchOffers = page.getByRole('textbox', { name: 'Kampanya veya işletme ara' })
  await searchOffers.fill('çay')
  await page.getByRole('button', { name: /Menünün yanında çay ikramı/ }).and(page.locator('[aria-expanded]')).click()
  const terms = page.getByRole('button', { name: 'Koşullar', exact: true })
  assert.equal(await terms.getAttribute('aria-expanded'), 'false')
  await terms.click()
  await page.getByText(/Öğrenci kartını ve kodu siparişte göster/).waitFor()
  await page.getByRole('button', { name: 'Tek kullanımlık kod al', exact: true }).waitFor()
  const directions = page.getByRole('link', { name: 'Yol tarifi, Google Haritalar', exact: true })
  assert.match(await directions.getAttribute('href'), /^https:\/\/www\.google\.com\/maps\/dir\//)
  const directionsBounds = await directions.boundingBox()
  assert.ok(directionsBounds?.width >= 44 && directionsBounds.height >= 44)
  assert.deepEqual(await scan(), [])
  await page.getByRole('button', { name: 'Haritada gör', exact: true }).click()
  await home.and(page.locator('[aria-selected="true"]')).waitFor()
  await page.getByRole('button', { name: 'Fırsat seçimini temizle', exact: true }).waitFor()
  await nav.getByRole('tab', { name: 'Fırsatlar', exact: true }).click()
  assert.equal(await searchOffers.inputValue(), 'çay')
  assert.equal(await terms.getAttribute('aria-expanded'), 'true')

  const guide = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
  await guide.goto(base)
  // A guest browses facilities from the map's list; only bookable ones offer hours, which ask to sign in.
  await guide.getByRole('button', { name: /^Tesisler · / }).click()
  await guide.getByRole('radiogroup', { name: 'Spor dalına göre filtrele', exact: true }).getByRole('radio', { name: 'Tenis', exact: true }).click()
  const southCourt = guide.getByRole('button', { name: 'Güney Tenis Kortu, haritada göster', exact: true })
  await southCourt.waitFor()
  assert.equal(await guide.getByRole('button', { name: 'Mersin Üniversitesi Stadyumu, haritada göster', exact: true }).count(), 0)
  assert.equal(await guide.getByRole('button', { name: 'Güney Tenis Kortu, boş saatler', exact: true }).count(), 0)
  await guide.getByRole('button', { name: 'Vadi Tenis Kortları, boş saatler', exact: true }).click()
  await guide.getByRole('heading', { name: 'Giriş yap', exact: true }).waitFor()
  await guide.getByRole('button', { name: 'Haritaya dön', exact: true }).click()
  await guide.getByRole('button', { name: /^Tesisler · / }).click()
  await guide.getByRole('heading', { name: 'Spor tesisleri', exact: true }).waitFor()
  if (process.env.FACILITY_GUIDE_SCREENSHOT) await guide.screenshot({ path: process.env.FACILITY_GUIDE_SCREENSHOT })
  await guide.setViewportSize({ width: 320, height: 720 })
  assert.equal(await guide.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  await guide.addScriptTag({ content: axe.source })
  assert.deepEqual(await guide.evaluate(async () => (await window.axe.run({
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'],
  })).violations.map(issue => issue.id)), [])

  const publicMap = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  await publicMap.goto(base + '/campus?tesis=vadi-tennis')
  await publicMap.getByRole('link', { name: 'Saatler', exact: true }).waitFor()
  assert.equal(await publicMap.getByText(/^İlk boş saat ·/).count(), 0)
  await publicMap.getByRole('button', { name: 'Vadi Tenis Kortları, rota seçenekleri', exact: true }).click()
  await publicMap.getByRole('link', { name: 'Pilot rezervasyonu', exact: true }).click()
  await publicMap.getByRole('heading', { name: 'Giriş yap', exact: true }).waitFor()
  assert.match(new URL(publicMap.url()).search, /facility=10000000-0000-4000-8000-000000000002/)
  console.log('Tarayıcı testi geçti: spor filtresi ve sıralaması, ilan paylaşımı, harita geçişi, takım ve rezervasyon takvimi, slot bildirimleri, misafir rehberi ve erişilebilirlik.')
} finally {
  if (browser) await browser.close()
  if (populated) {
    await db.query('begin')
    try {
      if (teamApplication) {
        await db.query('delete from pilot.ledger where reference=$1', [teamApplication])
        await db.query('delete from pilot.applications where id=$1', [teamApplication])
      }
      const { rows: extraReservations } = await db.query(
        'select id from pilot.reservations where slot=any($1::uuid[]) and id is distinct from $2::uuid',
        [[fixtures[1].slot, ...alternatives.map(option => option.id)], fixtures[1].reservation ?? null],
      )
      for (const { id } of extraReservations) {
        await db.query('delete from pilot.ledger where reference=$1', [id])
        await db.query('delete from pilot.reservations where id=$1', [id])
      }
      await db.query('delete from pilot.slots where id=any($1::uuid[])', [alternatives.map(option => option.id)])
      for (const item of fixtures) {
        await db.query('delete from pilot.ledger where reference=$1', [item.reservation ?? null])
        await db.query('delete from pilot.listings where id=$1', [item.listingId ?? null])
        await db.query('delete from pilot.reservations where id=$1', [item.reservation ?? null])
        await db.query('delete from pilot.slots where id=$1', [item.slot])
        await db.query('delete from pilot.facilities where id=$1', [item.facility])
      }
      if (originalPreferences) await db.query('update pilot.student_details set sports=$2 where member=$1', [viewer, originalPreferences.sports])
      else await db.query('delete from pilot.student_details where member=$1', [viewer])
      await db.query('commit')
    } catch (error) {
      await db.query('rollback')
      throw error
    }
  }
  await db.end()
}
