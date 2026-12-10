import Feather from '@expo/vector-icons/Feather'
import { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { dateTime, dayLabel, endOfSlot, money, timeLabel, type Facility, type Reservation } from '@zemin/pilot'
import { Button, EmptyState, SectionTabs } from './student-controls'
import { CalendarFeedback, useSlotCalendar } from './slot-calendar'
import { color, displayFont } from './theme'

const sections = ['Yaklaşan', 'Geçmiş'] as const
const calendarDay = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric' })
const calendarMonth = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', month: 'short' })
const calendarWeekday = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'short' })

export function cancellationDeadline(startsAt: string, minutes: number) {
  return new Date(Date.parse(startsAt) - minutes * 60000).toISOString()
}

export function Reservations({ facilities, upcoming, history, now, busy, justBooked, dismissJustBooked, openFacilities, openMap, createListing, openListings, cancel }: {
  facilities: Facility[]
  upcoming: Reservation[]
  history: Reservation[]
  now: number
  busy: boolean
  justBooked?: string
  dismissJustBooked: () => void
  openFacilities: () => void
  openMap: (facilityId: string) => void
  createListing: (item: Reservation) => void
  openListings: () => void
  cancel: (item: Reservation) => void
}) {
  const [section, setSection] = useState<typeof sections[number]>('Yaklaşan')
  const calendar = useSlotCalendar('reservation')
  const active = section === 'Yaklaşan'
  const records = active ? upcoming : history
  // Hours the facility closed that would still have been ahead: the student must not miss these.
  const rebooked = new Set(upcoming.map(item => `${item.facility}|${item.starts_at}`))
  const closures = history.filter(item => item.cancelled_by === 'staff' && Date.parse(item.starts_at) > now
    && !rebooked.has(`${item.facility}|${item.starts_at}`))

  return <View style={styles.stack}>
    <SectionTabs items={sections} selected={section} onSelect={setSection} label="Rezervasyon durumu" />
    {active && (() => {
      const booked = justBooked ? upcoming.find(item => `${item.facility}|${item.starts_at}` === justBooked) : undefined
      if (!booked) return null
      return <View style={styles.success} role="status">
        <Feather name="check-circle" size={20} color={color.action} aria-hidden />
        <View style={styles.historyCopy}>
          <Text style={styles.successTitle}>Rezervasyonun hazır: {booked.facility_name}, {dayLabel(booked.starts_at)} {timeLabel(booked.starts_at)}</Text>
          <Text style={styles.closureBody}>Eksik oyuncun varsa ilan aç; başvuranları sen seçersin, payları maç başlayınca test bakiyene geçer.</Text>
          <View style={styles.actions}>
            {!booked.listing_id && <Button label="Oyuncu bul" disabled={busy} onPress={() => { dismissJustBooked(); createListing(booked) }} />}
            <Button label="Tamam" secondary onPress={dismissJustBooked} />
          </View>
        </View>
      </View>
    })()}
    {active && closures.map(item => <View key={item.id} style={styles.closure} role="alert">
      <Feather name="alert-triangle" size={18} color={color.danger} aria-hidden />
      <View style={styles.historyCopy}>
        <Text style={styles.closureTitle}>{item.facility_name} · {dayLabel(item.starts_at)} {timeLabel(item.starts_at)} tesis tarafından iptal edildi</Text>
        {item.cancel_reason && <Text style={styles.closureBody}>Gerekçe: {item.cancel_reason}</Text>}
        <Text style={styles.closureBody}>{money(item.price)} test bakiyene iade edildi.{item.listing_id ? ' İlanındaki katılım blokeleri de iade edildi.' : ''}</Text>
      </View>
    </View>)}
    {records.length === 0 && (active
      ? <EmptyState icon="calendar" title="Yaklaşan rezervasyon yok"
        description="Bir tesiste boş saat seçtiğinde rezervasyonun burada görünür. Saati takım ilanına da dönüştürebilirsin.">
        <Button label="Boş saatleri gör" onPress={openFacilities} />
      </EmptyState>
      : <EmptyState icon="clock" title="Geçmiş rezervasyon yok" description="Oynadığın ve iptal ettiğin saatler burada listelenir." />)}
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
                accessibilityState={{ busy: calendar.pending === item.id, disabled: !!calendar.pending }}
                disabled={!!calendar.pending} onPress={() => {
                  if (item.status === 'confirmed') void calendar.exportSlot(item, !!mapKey)
                }}
                style={({ pressed }) => [styles.ticketButton, pressed && styles.pressed]}>
                {calendar.pending === item.id ? <ActivityIndicator size="small" color={color.accent} />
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
            <CalendarFeedback id={item.id} feedback={calendar.feedback} />
          </View>
        </View>
      </View>
    })}
    {!active && records.length > 0 && <View style={styles.history}>
      {records.map(item => <View key={item.id} style={styles.historyRow}>
        <View style={styles.historyCopy}>
          <Text style={styles.historyTitle}>{item.facility_name}</Text>
          <Text style={styles.muted}>{dayLabel(item.starts_at)} · {timeLabel(item.starts_at)}–{timeLabel(endOfSlot(item.starts_at))}</Text>
          {item.cancelled_by === 'staff' && item.cancel_reason && <Text style={styles.muted}>Tesis gerekçesi: {item.cancel_reason}</Text>}
        </View>
        <View style={styles.historyValue}>
          <Text style={styles.amount}>{money(item.price)}</Text>
          <Text style={styles.status}>{item.status !== 'cancelled' ? 'Tamamlandı' : item.cancelled_by === 'staff' ? 'Tesis iptal etti' : 'İptal edildi'}</Text>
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
  success: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 12, borderRadius: 10, backgroundColor: color.tint, borderWidth: 1, borderColor: color.action },
  successTitle: { color: color.ink, fontSize: 15, fontWeight: '800' },
  closure: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 12, borderRadius: 10, backgroundColor: color.dangerTint, borderWidth: 1, borderColor: color.danger },
  closureTitle: { color: color.ink, fontSize: 14, fontWeight: '800' },
  closureBody: { color: color.ink, fontSize: 13 },
  status: { color: color.muted, fontSize: 12, fontWeight: '700' },
})
