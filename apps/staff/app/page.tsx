'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createClient, dateTime, dayKey, dayLabel, endOfSlot, money, parseMoney, timeLabel, type Facility, type Reservation, type Slot } from '@zemin/pilot'
import { usePilot } from '@zemin/pilot/react'
import { OfferCheckout } from './offer-checkout'
import { OfferManagement } from './offer-management'
import { OperationsHealth } from './operations-health'
import { Attendance } from './attendance'
import { SlotCalendar } from './slot-calendar'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.NEXT_PUBLIC_SUPABASE_KEY
const client = url && key ? createClient(url, key, { auth: { detectSessionInUrl: false } }) : null
const requestId = () => crypto.randomUUID()

const hours = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'))
const hourOrder = [...hours.slice(18), ...hours.slice(0, 18)]
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const atHour = (day: string, hour: string) => `${day}T${hour}:00:00+03:00`

function shiftDay(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
}

type RuleValues = Pick<Facility, 'price' | 'advance_days' | 'cancel_minutes' | 'max_active_per_student'>

function RulesForm({ facility, busy, serverError, save }: { facility: Facility; busy: boolean; serverError: string; save: (rules: RuleValues) => Promise<boolean> }) {
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const price = parseMoney(String(fields.get('price') ?? ''))
    const advanceDays = Number(fields.get('advance_days'))
    const cancelMinutes = Number(fields.get('cancel_minutes'))
    const maxActive = Number(fields.get('max_active_per_student'))
    if (price === null || price > 10000000 || !Number.isInteger(advanceDays) || advanceDays < 1 || advanceDays > 30
      || !Number.isInteger(cancelMinutes) || cancelMinutes < 0 || cancelMinutes > 1440
      || !Number.isInteger(maxActive) || maxActive < 1 || maxActive > 20) {
      setError('Fiyatı, rezervasyon penceresini, iptal süresini ve aktif rezervasyon sınırını (1–20) kontrol edin.')
      return
    }
    setError('')
    setSaved(false)
    void save({ price, advance_days: advanceDays, cancel_minutes: cancelMinutes, max_active_per_student: maxActive }).then(setSaved)
  }

  return <form className="card" onSubmit={submit} onInput={() => setSaved(false)}>
    <h2>Rezervasyon koşulları</h2>
    <p className="muted">{facility.name}</p>
    <label>Saatlik test ücreti (TL)<input name="price" defaultValue={facility.price / 100} inputMode="decimal" required /></label>
    <label>Rezervasyon penceresi (gün)<input name="advance_days" type="number" min="1" max="30" defaultValue={facility.advance_days} required /></label>
    <label>İptal sınırı (başlangıçtan önce, dakika)<input name="cancel_minutes" type="number" min="0" max="1440" defaultValue={facility.cancel_minutes} required /></label>
    <label>Öğrenci başına aktif rezervasyon sınırı<input name="max_active_per_student" type="number" min="1" max="20" defaultValue={facility.max_active_per_student} required /></label>
    <p className="muted">Yeni koşullar sonraki rezervasyonlara uygulanır. Aktif rezervasyon sınırı, bir öğrencinin aynı anda sahip olabileceği başlamamış rezervasyon sayısını belirler.</p>
    {serverError && <p role="alert" className="error">{serverError}</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {saved && <p role="status">Koşullar kaydedildi.</p>}
    <button disabled={busy}>Koşulları kaydet</button>
  </form>
}

const weekdays: [number, string][] = [[1, 'Pzt'], [2, 'Sal'], [3, 'Çar'], [4, 'Per'], [5, 'Cum'], [6, 'Cmt'], [0, 'Paz']]

function BulkSlots({ facility, day, slots, busy, serverError, submit }: {
  facility: Facility; day: string; slots: Slot[]; busy: boolean; serverError: string
  submit: (starts: string[]) => Promise<boolean>
}) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [days, setDays] = useState<Set<number>>(new Set([0, 1, 2, 3, 4, 5, 6]))
  const [startHour, setStartHour] = useState('18')
  const [endHour, setEndHour] = useState('22')
  const first = from || day
  const last = to || day
  const valid = datePattern.test(first) && datePattern.test(last)
    && Number.isFinite(Date.parse(atHour(first, '00'))) && Number.isFinite(Date.parse(atHour(last, '00')))
  const span = valid ? Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86400000) + 1 : 0
  const existing = new Set(slots.map(slot => Date.parse(slot.starts_at)))
  const now = Date.now()
  let problem = ''
  const starts: string[] = []
  if (!valid) problem = 'Başlangıç ve bitiş tarihini seçin.'
  else if (span < 1) problem = 'Bitiş tarihi başlangıç tarihinden önce olamaz.'
  else if (span > 31) problem = 'Tarih aralığı en fazla 31 gün olabilir.'
  else if (Number(endHour) <= Number(startHour)) problem = 'Bitiş saati başlangıç saatinden sonra olmalı.'
  else if (days.size === 0) problem = 'En az bir gün seçin.'
  else {
    for (let index = 0; index < span; index++) {
      const date = shiftDay(first, index)
      if (!days.has(new Date(`${date}T12:00:00+03:00`).getUTCDay())) continue
      for (let hour = Number(startHour); hour < Number(endHour); hour++) {
        const value = atHour(date, String(hour).padStart(2, '0'))
        const time = Date.parse(value)
        if (time > now && !existing.has(time)) starts.push(value)
      }
    }
    if (starts.length > 200) problem = `Tek seferde en fazla 200 saat açılabilir (şu an ${starts.length}). Aralığı daraltın.`
  }
  const [failed, setFailed] = useState(false)

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (problem || starts.length === 0) return
    setFailed(false)
    if (!await submit(starts)) setFailed(true)
  }

  return <form className="card bulkForm" onSubmit={send} onInput={() => setFailed(false)}>
    <h2>Toplu saat aç</h2>
    <p className="muted">{facility.name} · İstanbul saati</p>
    <div className="offerFields">
      <label>Başlangıç tarihi<input type="date" value={first} onChange={event => setFrom(event.target.value)} required /></label>
      <label>Bitiş tarihi<input type="date" value={last} onChange={event => setTo(event.target.value)} required /></label>
    </div>
    <fieldset className="weekdays"><legend>Günler</legend>
      {weekdays.map(([value, label]) => <label key={value}>
        <input type="checkbox" checked={days.has(value)} onChange={event => {
          const next = new Set(days)
          if (event.target.checked) next.add(value); else next.delete(value)
          setDays(next)
        }} />{label}</label>)}
    </fieldset>
    <div className="offerFields">
      <label>Başlangıç saati<select value={startHour} onChange={event => setStartHour(event.target.value)}>
        {hours.map(hour => <option key={hour} value={String(Number(hour))}>{hour}:00</option>)}
      </select></label>
      <label>Bitiş saati (dahil değil)<select value={endHour} onChange={event => setEndHour(event.target.value)}>
        {[...hours.slice(1), '24'].map(hour => <option key={hour} value={String(Number(hour))}>{hour}:00</option>)}
      </select></label>
    </div>
    {problem ? <p className="error" role="alert">{problem}</p>
      : starts.length > 0 ? <p className="muted" role="status">{starts.length} yeni saat yayımlanacak</p>
      : <p className="muted" role="status">Yayımlanacak yeni saat yok. Seçilen saatler geçmişte veya zaten takvimde.</p>}
    {failed && serverError && <p className="error" role="alert">{serverError}</p>}
    <button disabled={busy || Boolean(problem) || starts.length === 0}>Saatleri yayımla</button>
  </form>
}

function CancelDialog({ reservation, busy, serverError, onClose, submit }: {
  reservation: Reservation | null; busy: boolean; serverError: string
  onClose: () => void; submit: (reason: string) => Promise<boolean>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (reservation && !dialog.current?.open) {
      setReason(''); setProblem(''); setFailed(false)
      dialog.current?.showModal()
    }
  }, [reservation])

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = reason.trim()
    if (text.length < 3 || text.length > 200) {
      setProblem('İptal gerekçesi 3–200 karakter olmalı.')
      return
    }
    setProblem('')
    setFailed(false)
    if (await submit(text)) dialog.current?.close()
    else setFailed(true)
  }

  return <dialog ref={dialog} aria-labelledby="cancel-dialog-title" onClose={onClose}
    onCancel={event => { if (busy) event.preventDefault() }}>
    {reservation && <form className="dialogBody" onSubmit={confirm}>
      <h2 id="cancel-dialog-title">Rezervasyonu iptal et</h2>
      <p><strong>{reservation.facility_name}</strong></p>
      <p>{dateTime(reservation.starts_at)} – {timeLabel(endOfSlot(reservation.starts_at))}</p>
      <p>Öğrenci: {reservation.student_name}</p>
      <label>İptal gerekçesi (öğrenciye gösterilir)
        <textarea value={reason} maxLength={200} minLength={3} required onChange={event => setReason(event.target.value)} />
      </label>
      <p className="muted">Öğrenciye ve kabul edilen oyunculara ücretleri iade edilir. Saat kapatılır; isterseniz takvimden yeniden yayımlayabilirsiniz.</p>
      {problem && <p className="error" role="alert">{problem}</p>}
      {failed && serverError && <p className="error" role="alert">{serverError}</p>}
      <div className="dialogActions">
        <button className="secondary" type="button" autoFocus disabled={busy} onClick={() => dialog.current?.close()}>Vazgeç</button>
        <button className="dangerButton" disabled={busy}>Rezervasyonu iptal et</button>
      </div>
    </form>}
  </dialog>
}

export default function StaffPage() {
  const { member, data, error, busy, authenticate, refresh, act, signOut } = usePilot(client, requestId)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [slotError, setSlotError] = useState('')
  const [notice, setNotice] = useState('')
  const [slotDate, setSlotDate] = useState('')
  const [selectedHour, setSelectedHour] = useState('')
  const [allDays, setAllDays] = useState(false)
  const [reservationStatus, setReservationStatus] = useState('all')
  const [failedForm, setFailedForm] = useState<'slot' | 'bulk' | 'rules' | ''>('')
  const [cancelling, setCancelling] = useState<Reservation | null>(null)
  const [updatedAt, setUpdatedAt] = useState('')
  const facility = data?.facilities.find(item => item.id === selectedId) ?? data?.facilities[0]
  const slots = data?.slots.filter(item => item.facility === facility?.id) ?? []
  const reservations = data?.reservations.filter(item => item.facility === facility?.id) ?? []
  const now = Date.now()
  useEffect(() => {
    if (data) setUpdatedAt(new Date().toISOString())
  }, [data])
  useEffect(() => {
    if (!member || busy) return
    const tick = () => { if (document.visibilityState === 'visible') void refresh() }
    const timer = setInterval(tick, 30000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [member, busy, refresh])
  const today = dayKey(new Date(now).toISOString())
  const day = slotDate || (slots[0] ? dayKey(slots[0].starts_at) : today)
  const calendarSlots = allDays ? slots : slots.filter(slot => dayKey(slot.starts_at) === day)
  const dayReservations = allDays ? reservations : reservations.filter(item => dayKey(item.starts_at) === day)
  const visibleReservations = dayReservations.filter(item => reservationStatus === 'all' || item.status === reservationStatus)
  const studentsByStart = new Map(dayReservations.filter(item => item.status === 'confirmed')
    .map(item => [Date.parse(item.starts_at), item.team?.length ? `${item.student_name} · Takım: ${item.team.join(', ')}` : item.student_name]))
  const scheduled = new Set(slots.map(slot => Date.parse(slot.starts_at)))
  const freeHours = new Set(hourOrder.filter(hour => {
    const start = Date.parse(atHour(day, hour))
    return start > now && !scheduled.has(start)
  }))
  const slotHour = freeHours.has(selectedHour) ? selectedHour : freeHours.values().next().value ?? ''
  const slotStart = slotHour ? atHour(day, slotHour) : null
  const shortDays = Array.from(new Set(slots.map(slot => dayKey(slot.starts_at)))).slice(0, 5)

  function pickDay(value: string) {
    if (!datePattern.test(value) || !Number.isFinite(Date.parse(atHour(value, '00')))) return
    setSlotDate(value)
    setAllDays(false)
    setSlotError('')
    setNotice('')
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (await authenticate(email, sent ? code : undefined) && !sent) setSent(true)
  }

  async function addSlot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!facility) return
    setNotice('')
    setSlotError('')
    setFailedForm('')
    if (!slotStart) {
      setSlotError('Geçerli bir tarih ve saat seçin.')
      return
    }
    const starts_at = slotStart
    if (await act('add_slot', { id: facility.id, starts_at })) {
      setSlotDate(day)
      setNotice(`${facility.name} · ${dateTime(starts_at)} yayımlandı.`)
    } else setFailedForm('slot')
  }

  async function addBulk(starts: string[]) {
    if (!facility) return false
    setNotice('')
    setFailedForm('')
    for (let index = 0; index < starts.length; index += 200) {
      if (!await act('add_slots', { id: facility.id, starts_at: starts.slice(index, index + 200) })) {
        setFailedForm('bulk')
        return false
      }
    }
    setNotice(`${facility.name} · ${starts.length} saat için yayımlama istendi; takvimde zaten bulunan saatler atlandı.`)
    return true
  }

  async function cancelReservation(reason: string) {
    if (!cancelling) return false
    setNotice('')
    const target = cancelling
    const ok = await act('staff_cancel', { id: target.id, reason })
    if (ok) setNotice(`${target.facility_name} · ${dateTime(target.starts_at)} · ${target.student_name} rezervasyonu iptal edildi, ücretler iade edildi.`)
    return ok
  }

  return <>
    <a href="#panel" className="skipLink">Ana içeriğe geç</a>
    <main id="panel">
    <header className="top">
      <div><p className="brand">Zemin Senin</p><h1>Görevli paneli</h1></div>
      {member && <div className="account"><span>{data?.profile.name}</span><button className="secondary" disabled={busy} onClick={() => {
        setSent(false); setCode(''); void signOut()
      }}>Çıkış</button></div>}
    </header>
    {error && !failedForm && !cancelling && <p role="alert" className="error">{error}</p>}
    {!client ? <section className="card"><h2>Bağlantı ayarı gerekli</h2><p>Pilot Supabase ayarlarını panelin ortam değişkenlerine ekleyin.</p></section>
      : member === undefined ? <p>Oturum kontrol ediliyor…</p>
      : !member ? <form className="card login" onSubmit={login}>
        <h2>Görevli girişi</h2>
        <label>E-posta<input name="email" type="email" spellCheck={false} autoComplete="email" required value={email} onChange={event => {
          setEmail(event.target.value); setSent(false); setCode('')
        }} /></label>
        {sent && <label>Giriş kodu<input name="code" spellCheck={false} inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={event => setCode(event.target.value)} /></label>}
        <button disabled={busy}>{sent ? 'Giriş yap' : 'Kod gönder'}</button>
        {sent && <button type="button" className="secondary" disabled={busy} onClick={() => void authenticate(email)}>Yeni kod iste</button>}
      </form>
      : !data ? <section className="card"><p>Panel verileri yükleniyor.</p><button onClick={() => void refresh()}>Yenile</button></section>
      : data.profile.role !== 'staff' ? <section className="card"><h2>Öğrenci hesabı</h2><p>Bu panel tesis görevlileri içindir. Öğrenci işlemleri için mobil uygulamayı açın.</p></section>
      : !facility ? <OperationsHealth key={`health-${member}`} client={client} />
      : <>
        <OperationsHealth key={`health-${member}`} client={client} />
        <div className="toolbar">
          <label>Tesis<select value={facility.id} onChange={event => { setSelectedId(event.target.value); setFailedForm(''); setSlotError(''); setNotice(''); setSlotDate(''); setSelectedHour(''); setAllDays(false); setReservationStatus('all') }}>
            {data.facilities.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <div className="toolbarActions">
            <a className="jump" href="#add-slot">Saat ekle</a>
            <a className="jump" href="#reservations">Rezervasyonlar</a>
            <span className="refreshInfo">
              {updatedAt && <span className="muted">Son güncelleme: {timeLabel(updatedAt)}</span>}
              <button className="secondary" disabled={busy} onClick={() => void refresh()}>Verileri yenile</button>
            </span>
          </div>
        </div>
        <section className="dateBar" aria-label="Takvim günü">
          <div className="dateControls">
            <button type="button" className="secondary dayNav" aria-label="Önceki gün"
              onClick={() => pickDay(shiftDay(day, -1))}>‹</button>
            <label>Takvim günü<input name="calendar-day" type="date" value={day}
              onChange={event => pickDay(event.target.value)} /></label>
            <button type="button" className="secondary dayNav" aria-label="Sonraki gün"
              onClick={() => pickDay(shiftDay(day, 1))}>›</button>
            <button type="button" className="secondary" onClick={() => pickDay(today)}>Bugün</button>
            <button type="button" className={allDays ? '' : 'secondary'} aria-pressed={allDays}
              onClick={() => setAllDays(!allDays)}>Tüm günler</button>
          </div>
          {shortDays.length > 0 && <div className="dateShortcuts" aria-label="Yaklaşan günler">
            {shortDays.map(value => <button key={value} type="button"
              className={day === value && !allDays ? 'dateActive' : 'dateShortcut'} aria-pressed={day === value && !allDays}
              onClick={() => pickDay(value)}>{dayLabel(atHour(value, '12'))}</button>)}
          </div>}
        </section>
        {notice && <p role="status" className="notice">{notice}</p>}
        <div className="workspace">
          <SlotCalendar key={facility.id} facilityName={facility.name} slots={calendarSlots} showDates={allDays}
            studentsByStart={studentsByStart} busy={busy} error={error}
            changePublication={async slot => {
              setNotice('')
              setFailedForm('')
              const ok = await act('publish_slot', { id: slot.id, published: !slot.published })
              if (ok) setNotice(`${facility.name} · ${dateTime(slot.starts_at)} ${slot.published ? 'kapatıldı' : 'yayımlandı'}.`)
              return ok
            }} />
          <div className="sidebar">
            <form className="card" onSubmit={addSlot}>
              <h2 id="add-slot">Takvime saat ekle</h2>
              <p className="muted">{facility.name} · {dayLabel(atHour(day, '12'))}</p>
              <label>Başlangıç saati (İstanbul)<select name="hour" value={slotHour} disabled={!slotStart}
                onChange={event => setSelectedHour(event.target.value)}>
                {!slotStart && <option value="">Eklenebilecek saat yok</option>}
                {hours.map(hour =>
                  <option key={hour} value={hour} disabled={!freeHours.has(hour)}>{hour}:00</option>)}
              </select></label>
              {slotStart ? <p className="muted">{timeLabel(slotStart)} – {timeLabel(endOfSlot(slotStart))} yayımlanacak.</p>
                : <p className="muted">Yeni bir saat eklemek için başka bir gün seçin.</p>}
              {slotError && <p className="error" role="alert">{slotError}</p>}
              {failedForm === 'slot' && error && <p className="error" role="alert">{error}</p>}
              <button disabled={busy || !slotStart}>Saati yayımla</button>
            </form>
            <BulkSlots key={facility.id} facility={facility} day={day} slots={slots} busy={busy}
              serverError={failedForm === 'bulk' ? error : ''} submit={addBulk} />
            <RulesForm key={`rules-${facility.id}`} facility={facility} busy={busy} serverError={failedForm === 'rules' ? error : ''}
              save={async rules => {
                setFailedForm('')
                const ok = await act('facility_rules', { id: facility.id, ...rules })
                if (!ok) setFailedForm('rules')
                return ok
              }} />
          </div>
        </div>
        <section className="card" aria-labelledby="reservations">
          <div className="sectionTop">
            <div>
              <h2 id="reservations">Rezervasyonlar</h2>
              <p className="muted">{facility.name} · {allDays ? 'Tüm günler' : dayLabel(atHour(day, '12'))}</p>
            </div>
            <label>Rezervasyon durumu<select value={reservationStatus} onChange={event => setReservationStatus(event.target.value)}>
              <option value="all">Tümü</option>
              <option value="confirmed">Onaylandı</option>
              <option value="cancelled">İptal edildi</option>
            </select></label>
          </div>
          {visibleReservations.length === 0 ? <p className="muted">Bu görünümde rezervasyon yok.</p> : <div className="tableWrap"><table>
            <thead><tr><th scope="col">Saat</th><th scope="col">Öğrenci</th><th scope="col">Test ücreti</th><th scope="col">Durum</th><th scope="col">İşlem</th></tr></thead>
            <tbody>{visibleReservations.map(item => <tr key={item.id}>
              <th scope="row">{allDays ? dateTime(item.starts_at) : timeLabel(item.starts_at)}</th>
              <td>{item.student_name}{item.team && item.team.length > 0 && <span className="cellNote">Takım: {item.team.join(', ')}</span>}</td>
              <td className="tableAmount">{money(item.price)}</td>
              <td><span className={`slotStatus ${item.status === 'confirmed' ? 'slotBooked' : 'slotClosed'}`}>
                {item.status === 'confirmed' ? 'Onaylandı' : item.cancelled_by === 'staff' ? 'Tesis iptal etti'
                  : item.cancelled_by === 'student' ? 'Öğrenci iptal etti' : 'İptal edildi'}
              </span>{item.status === 'cancelled' && item.cancel_reason && <span className="cellNote">{item.cancel_reason}</span>}</td>
              <td>{item.status === 'confirmed' && Date.parse(item.starts_at) > now
                ? <button className="secondary rowAction" disabled={busy}
                  aria-label={`${item.student_name} · ${dateTime(item.starts_at)} · Rezervasyonu iptal et`}
                  onClick={() => { setFailedForm(''); setCancelling(item) }}>İptal et</button> : '—'}</td>
            </tr>)}</tbody></table></div>}
        </section>
        <Attendance key={`attendance-${facility.id}`} client={client} facilityId={facility.id} facilityName={facility.name} />
        <CancelDialog reservation={cancelling} busy={busy} serverError={error} onClose={() => setCancelling(null)} submit={cancelReservation} />
      </>}
    {client && member && data?.profile.role === 'staff' && <>
      <OfferCheckout key={`checkout-${member}`} client={client} unassigned={!facility} />
      <OfferManagement key={`management-${member}`} client={client} />
    </>}
    </main>
  </>
}
