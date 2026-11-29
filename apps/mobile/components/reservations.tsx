import Feather from '@expo/vector-icons/Feather'
import { useRef, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { dateTime, dayLabel, endOfSlot, money, timeLabel, type Facility, type Reservation } from '@zemin/pilot'
import { Button, EmptyState, SectionTabs } from './student-controls'
import { saveCalendar } from './save-calendar'
import { color, displayFont } from './theme'

const sections = ['Yaklaşan', 'Geçmiş'] as const
const calendarDay = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric' })
const calendarMonth = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', month: 'short' })
const calendarWeekday = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'short' })

export function cancellationDeadline(startsAt: string, minutes: number) {
  return new Date(Date.parse(startsAt) - minutes * 60000).toISOString()
}

export function Reservations({ facilities, upcoming, history, now, busy, openFacilities, openMap, createListing, openListings, cancel }: {
  facilities: Facility[]
  upcoming: Reservation[]
  history: Reservation[]
  now: number
  busy: boolean
  openFacilities: () => void
  openMap: (facilityId: string) => void
  createListing: (item: Reservation) => void
  openListings: () => void
  cancel: (item: Reservation) => void
}) {
  const [section, setSection] = useState<typeof sections[number]>('Yaklaşan')
  const calendarSending = useRef(false)
  const [calendarPending, setCalendarPending] = useState<string>()
  const [calendarFeedback, setCalendarFeedback] = useState<{ id: string; error?: boolean }>()
  const active = section === 'Yaklaşan'
  const records = active ? upcoming : history

  async function exportToCalendar(item: Reservation, mapKey?: string | null) {
    if (calendarSending.current || item.status !== 'confirmed' || Date.parse(item.starts_at) <= Date.now()) return
    calendarSending.current = true
    setCalendarPending(item.id)
    setCalendarFeedback(undefined)
    try {
      await saveCalendar('zemin-senin-rezervasyon.ics', {
        uid: 'reservation-' + item.id + '@zeminsenin.app',
        title: item.facility_name + ' · Zemin Senin',
        start: Date.parse(item.starts_at),
        end: Date.parse(endOfSlot(item.starts_at)),
        location: mapKey ? item.facility_name + ', Mersin Üniversitesi Çiftlikköy Kampüsü' : item.facility_name,
      }, true)
      if (Platform.OS === 'web') setCalendarFeedback({ id: item.id })
    } catch {
      setCalendarFeedback({ id: item.id, error: true })
    } finally {
      calendarSending.current = false
      setCalendarPending(undefined)
    }
  }

  return <View style={styles.stack}>
    <SectionTabs items={sections} selected={section} onSelect={setSection} label="Rezervasyon durumu" />
    {records.length === 0 && (active
      ? <EmptyState icon="calendar" title="Yaklaşan rezervasyon yok">
        <Button label="Tesisleri gör" onPress={openFacilities} />
      </EmptyState>
      : <EmptyState icon="clock" title="Geçmiş rezervasyon yok" />)}
    {active && records.map(item => {
      const mapKey = facilities.find(facility => facility.id === item.facility)?.campus_map_key
      const start = Date.parse(item.starts_at)
      const hours = `${timeLabel(item.starts_at)}–${timeLabel(endOfSlot(item.starts_at))}`
      const deadline = cancellationDeadline(item.starts_at, item.cancel_minutes)
      const canCancel = now <= Date.parse(deadline)

      return <View key={item.id} style={styles.stack}>
        <View style={styles.reservation}>
          <View style={styles.ticket}>
            <View style={styles.date} accessible accessibilityLabel={dayLabel(item.starts_at)}>
              <Text style={styles.dateDay}>{calendarDay.format(start)}</Text>
              <Text style={styles.dateMonth}>{calendarMonth.format(start)}</Text>
            </View>
            <View style={styles.ticketCopy}>
              <Text accessibilityRole="header" maxFontSizeMultiplier={1.65} style={styles.ticketTitle}>{item.facility_name}</Text>
              <Text style={styles.ticketTime}>{calendarWeekday.format(start)} · {hours}</Text>
              <View style={styles.ticketStatus}>
                <Feather name="check" size={14} color={color.accent} aria-hidden />
                <Text style={styles.ticketStatusText}>Onaylandı</Text>
              </View>
            </View>
            <View style={styles.ticketActions}>
              {mapKey && <Pressable accessibilityRole="button" accessibilityLabel="Tesisi haritada gör" onPress={() => openMap(mapKey)}
                style={({ pressed }) => [styles.ticketButton, pressed && styles.pressed]}>
                <Feather name="map-pin" size={19} color={color.accent} aria-hidden />
              </Pressable>}
              <Pressable accessibilityRole="button" accessibilityLabel="Takvime ekle"
                accessibilityState={{ busy: calendarPending === item.id, disabled: !!calendarPending }}
                disabled={!!calendarPending} onPress={() => void exportToCalendar(item, mapKey)}
                style={({ pressed }) => [styles.ticketButton, pressed && styles.pressed]}>
                {calendarPending === item.id ? <ActivityIndicator size="small" color={color.accent} />
                  : <Feather name="calendar" size={19} color={color.accent} aria-hidden />}
              </Pressable>
            </View>
          </View>
          <View style={styles.reservationBody}>
            <View style={styles.facts}>
              <View style={styles.fact}>
                <Text style={styles.muted}>Test ücreti</Text>
                <Text style={styles.amount}>{money(item.price)}</Text>
              </View>
              <View style={styles.fact}>
                <Text style={styles.muted}>Son iptal</Text>
                <Text style={[styles.amount, !canCancel && styles.warning]}>{canCancel ? dateTime(deadline) : 'İptal süresi geçti'}</Text>
              </View>
            </View>
            <View style={styles.actions}>
              {item.listing_id
                ? <Button label="İlanlarımı gör" disabled={busy} onPress={openListings} />
                : <Button label="İlan aç" disabled={busy} onPress={() => createListing(item)} />}
              {canCancel && <Button label="Rezervasyonu iptal et" secondary disabled={busy} onPress={() => cancel(item)} />}
            </View>
            {calendarFeedback?.id === item.id && <Text role={calendarFeedback.error ? 'alert' : 'status'}
              accessibilityLiveRegion="polite" style={calendarFeedback.error ? styles.warning : styles.muted}>
              {calendarFeedback.error ? 'Takvim dosyası açılamadı. Tekrar dene.' : 'Takvim dosyası hazır.'}
            </Text>}
          </View>
        </View>
      </View>
    })}
    {!active && records.length > 0 && <View style={styles.history}>
      {records.map(item => <View key={item.id} style={styles.historyRow}>
        <View style={styles.historyCopy}>
          <Text style={styles.historyTitle}>{item.facility_name}</Text>
          <Text style={styles.muted}>{dayLabel(item.starts_at)} · {timeLabel(item.starts_at)}–{timeLabel(endOfSlot(item.starts_at))}</Text>
        </View>
        <View style={styles.historyValue}>
          <Text style={styles.amount}>{money(item.price)}</Text>
          <Text style={styles.status}>{item.status === 'cancelled' ? 'İptal edildi' : 'Süresi geçti'}</Text>
        </View>
      </View>)}
    </View>}
  </View>
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  reservation: { backgroundColor: color.surface, borderRadius: 14, borderWidth: 1, borderColor: color.line, overflow: 'hidden' },
  ticket: { backgroundColor: color.forest, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  date: { minWidth: 51, alignItems: 'center', justifyContent: 'center', backgroundColor: color.accent, paddingVertical: 5, paddingHorizontal: 7, borderRadius: 8 },
  dateDay: { color: color.ink, fontFamily: displayFont, fontSize: 28, fontVariant: ['tabular-nums'] },
  dateMonth: { color: color.ink, fontSize: 12, fontWeight: '800' },
  ticketCopy: { flex: 1, minWidth: 0, gap: 4 },
  ticketTitle: { color: color.surface, fontFamily: displayFont, fontSize: 30 },
  ticketTime: { color: color.onDark, fontSize: 14 },
  ticketStatus: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  ticketStatusText: { color: color.accent, fontSize: 12, fontWeight: '800' },
  reservationBody: { padding: 13, gap: 10 },
  muted: { color: color.muted, fontSize: 13, lineHeight: 19 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  fact: { flexGrow: 1, minWidth: 125, flexBasis: '45%', gap: 3 },
  amount: { color: color.ink, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  warning: { color: color.danger },
  ticketActions: { gap: 6 },
  ticketButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: color.onDark },
  pressed: { opacity: .72 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  history: { borderTopWidth: 1, borderColor: color.line },
  historyRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderColor: color.line },
  historyCopy: { flexGrow: 1, flexShrink: 1, minWidth: 135, gap: 3 },
  historyTitle: { color: color.ink, fontWeight: '800', fontSize: 15 },
  historyValue: { gap: 3, alignItems: 'flex-end' },
  status: { color: color.muted, fontSize: 12, fontWeight: '700' },
})
