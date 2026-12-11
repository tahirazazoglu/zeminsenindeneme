import Feather from '@expo/vector-icons/Feather'
import { useCallback, useEffect, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { dayKey, dayLabel, endOfSlot, money, preferredSport, timeLabel, type Facility, type Slot } from '@zemin/pilot'
import { Disclosure, EmptyState } from './student-controls'
import { color, displayFont } from './theme'

const weekday = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'short' })
const month = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', month: 'short' })
const dayNumber = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric' })
const hourOfDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', hourCycle: 'h23' })
// Time-first search: with many facilities, students usually know when they are free before they know where.
const windows = [
  { key: 'morning', label: 'Sabah', from: 6, to: 12 },
  { key: 'afternoon', label: 'Öğleden sonra', from: 12, to: 17 },
  { key: 'evening', label: 'Akşam', from: 17, to: 24 },
] as const

export function useBookingSelection(facilities: Facility[], slots: Slot[], now: number) {
  const [facilityId, setFacilityId] = useState<string>()
  const [dayId, setDayId] = useState<string>()
  const [slotId, setSlotId] = useState<string>()
  const grouped = new Map<string, Slot[]>()
  const nextAvailable = new Map<string, Slot>()

  for (const slot of slots) {
    if (!slot.booked && Date.parse(slot.starts_at) > now && !nextAvailable.has(slot.facility)) nextAvailable.set(slot.facility, slot)
  }
  const facility = facilities.find(item => item.id === facilityId)
    ?? facilities.find(item => nextAvailable.has(item.id)) ?? facilities[0]
  for (const slot of slots) {
    if (slot.facility !== facility?.id || Date.parse(slot.starts_at) <= now) continue
    const key = dayKey(slot.starts_at)
    const group = grouped.get(key)
    if (group) group.push(slot)
    else grouped.set(key, [slot])
  }

  const days = Array.from(grouped.entries())
  const defaultDay = days.find(([, group]) => group.some(slot => !slot.booked)) ?? days[0]
  const currentDay = dayId && grouped.has(dayId) ? dayId : defaultDay?.[0]
  const daySlots = currentDay ? grouped.get(currentDay) ?? [] : []
  const selected = daySlots.find(slot => slot.id === slotId && !slot.booked)

  function selectFacility(id: string) {
    setFacilityId(id)
    if (id === facility?.id) return
    setDayId(undefined)
    setSlotId(undefined)
  }

  function selectDay(id: string) {
    if (id === currentDay) return
    setFacilityId(facility?.id)
    setDayId(id)
    setSlotId(undefined)
  }

  const selectExactSlot = useCallback((slot: Slot) => {
    setFacilityId(slot.facility)
    setDayId(dayKey(slot.starts_at))
    setSlotId(slot.id)
  }, [])

  const reset = useCallback(() => {
    setFacilityId(undefined)
    setDayId(undefined)
    setSlotId(undefined)
  }, [])

  function selectSlot(id: string) {
    setFacilityId(facility?.id)
    setSlotId(id)
  }

  return { slots, now, facility, nextAvailable, days, currentDay, daySlots, selected, selectFacility, selectDay, selectSlot, selectExactSlot,
    clearSlot: () => setSlotId(undefined), reset }
}

type Selection = ReturnType<typeof useBookingSelection>

export function FacilityBooking({ facilities, selection, fixed, openMap, openListings, watched, pendingWatch, ownSlots, toggleWatch, alertFocusSlot, onAlertTile, openFirstAvailable }: {
  facilities: Facility[]
  selection: Selection
  // Opened from one facility: its name is already the sheet's title, so skip the facility picker.
  fixed?: boolean
  openMap: (facilityId: string) => void
  openListings: (facility: Facility) => void
  watched: Set<string>
  pendingWatch?: string
  ownSlots: Set<string>
  toggleWatch: (slotId: string, enabled: boolean) => void
  alertFocusSlot?: string
  onAlertTile: (target: ComponentRef<typeof Pressable> | null) => void
  openFirstAvailable: (slot: Slot) => void
}) {
  const { fontScale } = useWindowDimensions()
  const [showFacilities, setShowFacilities] = useState(false)
  // Many facilities: choose a sport first, then facilities are listed soonest free hour first.
  const [sport, setSport] = useState<string>()
  const [timeWindow, setTimeWindow] = useState<(typeof windows)[number]['key']>()
  // An exact start hour inside the chosen part of the day, for students who know exactly when they are free.
  const [exactHour, setExactHour] = useState<number>()
  const [onlyAvailable, setOnlyAvailable] = useState(false)
  useEffect(() => { if (alertFocusSlot) setOnlyAvailable(false) }, [alertFocusSlot])
  const { slots, now, facility, nextAvailable, days, currentDay, daySlots, selected, selectFacility, selectDay, selectSlot } = selection

  if (!facility) return <Text style={styles.muted}>Rezervasyona açık tesis yok.</Text>

  const mapKey = facility.campus_map_key
  const firstAvailable = nextAvailable.get(facility.id)
  const cancelMinutes = facility.cancel_minutes
  const cutoff = cancelMinutes % 60 === 0 ? `${cancelMinutes / 60} saat` : `${cancelMinutes} dakika`
  const cancellation = cancelMinutes === 0
    ? 'Başlangıca kadar iptal edebilirsin.'
    : `En geç başlangıçtan ${cutoff} önce iptal edebilirsin.`
  const sportName = (item: Facility) => item.sport.trim()
  const sportNames = Array.from(new Set(facilities.map(sportName))).sort((a, b) => a.localeCompare(b, 'tr'))
  const range = windows.find(item => item.key === timeWindow)
  const nextInWindow = new Map<string, Slot>()
  if (range) for (const slot of slots) {
    if (slot.booked || Date.parse(slot.starts_at) <= now || nextInWindow.has(slot.facility)) continue
    const hour = Number(hourOfDay.format(new Date(slot.starts_at)))
    if (exactHour !== undefined ? hour === exactHour : hour >= range.from && hour < range.to) nextInWindow.set(slot.facility, slot)
  }
  const nextFor = (item: Facility) => range ? nextInWindow.get(item.id) : nextAvailable.get(item.id)
  const soonest = (item: Facility) => {
    const next = nextFor(item)
    return next ? Date.parse(next.starts_at) : Number.POSITIVE_INFINITY
  }
  const ranked = facilities.filter(item => (!sport || sportName(item) === sport) && (!range || nextInWindow.has(item.id))).sort((a, b) => soonest(a) - soonest(b))
  const topFacilities = ranked.slice(0, 3)
  const pickerFacilities = showFacilities || sport || range ? ranked : topFacilities.some(item => item.id === facility.id) || ranked.length <= 3
    ? topFacilities : [...topFacilities.slice(0, 2), facility]
  const availableCount = daySlots.filter(slot => !slot.booked).length
  const canFilter = availableCount > 0 && availableCount < daySlots.length
  const visibleSlots = onlyAvailable && canFilter ? daySlots.filter(slot => !slot.booked) : daySlots

  return <View style={styles.layout}>
    {!fixed && facilities.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup" accessibilityLabel="Ne zaman" contentContainerStyle={styles.sportRow} style={styles.sportScroll}>
      {[undefined, ...windows].map(item => {
        const chosen = timeWindow === item?.key
        return <Pressable key={item?.key ?? 'any'} accessibilityRole="radio" aria-checked={chosen}
          onPress={() => { setTimeWindow(item?.key); setExactHour(undefined) }}
          style={({ pressed }) => [styles.sportChip, chosen && styles.sportChipActive, pressed && styles.pressed]}>
          {item && <Feather name={item.key === 'morning' ? 'sunrise' : item.key === 'afternoon' ? 'sun' : 'moon'} size={14}
            color={chosen ? color.surface : color.action} aria-hidden />}
          <Text style={[styles.sportChipText, chosen && styles.sportChipTextActive]}>{item?.label ?? 'En yakın'}</Text>
        </Pressable>
      })}
    </ScrollView>}
    {!fixed && range && <ScrollView horizontal showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup" accessibilityLabel="Başlangıç saati" contentContainerStyle={styles.sportRow} style={styles.sportScroll}>
      {[undefined, ...Array.from({ length: Math.min(range.to, 23) - Math.max(range.from, 8) }, (_, index) => Math.max(range.from, 8) + index)].map(hour => {
        const chosen = exactHour === hour
        return <Pressable key={hour ?? 'any'} accessibilityRole="radio" aria-checked={chosen}
          accessibilityLabel={hour === undefined ? `${range.label} boyunca` : `${String(hour).padStart(2, '0')}:00`}
          onPress={() => setExactHour(hour)}
          style={({ pressed }) => [styles.hourChip, chosen && styles.sportChipActive, pressed && styles.pressed]}>
          <Text style={[styles.sportChipText, chosen && styles.sportChipTextActive]}>{hour === undefined ? 'Herhangi' : `${String(hour).padStart(2, '0')}:00`}</Text>
        </Pressable>
      })}
    </ScrollView>}
    {!fixed && sportNames.length > 2 && <ScrollView horizontal showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup" accessibilityLabel="Spor" contentContainerStyle={styles.sportRow} style={styles.sportScroll}>
      {[undefined, ...sportNames].map(name => {
        const chosen = sport === name
        return <Pressable key={name ?? 'all'} accessibilityRole="radio" aria-checked={chosen}
          onPress={() => {
            setSport(name)
            const first = facilities.filter(item => !name || sportName(item) === name).sort((a, b) => soonest(a) - soonest(b))[0]
            if (name && first && sportName(facility) !== name) selectFacility(first.id)
          }}
          style={({ pressed }) => [styles.sportChip, chosen && styles.sportChipActive, pressed && styles.pressed]}>
          <Text style={[styles.sportChipText, chosen && styles.sportChipTextActive]}>{name ?? 'Tümü'}</Text>
        </Pressable>
      })}
    </ScrollView>}
    {!fixed && range && ranked.length === 0 && <Text style={styles.muted}>Bu saatte boş tesis yok. Başka bir saat ya da spor seç.</Text>}
    {!fixed && facilities.length > 1 && ranked.length > 0 && <View style={styles.facilityPicker}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Rezervasyon tesisi">
        {pickerFacilities.map(item => {
            const active = facility.id === item.id
            const next = nextFor(item)
            const sport = preferredSport(item.sport)
            return <Pressable key={item.id} accessibilityRole="radio" accessibilityLabel={item.name}
              accessibilityHint={next ? dayLabel(next.starts_at) + ' ' + timeLabel(next.starts_at) : 'Boş saat yok'}
              aria-checked={active} onPress={() => range && next ? selection.selectExactSlot(next) : selectFacility(item.id)}
              style={({ pressed }) => [styles.facilityOption, active && styles.facilityActive, pressed && styles.pressed]}>
              <View style={styles.facilityIcon} aria-hidden>
                <Feather name={active ? 'check' : sport === 'football' ? 'target' : sport === 'tennis' ? 'circle' : 'activity'} size={19} color={color.action} />
              </View>
              <View style={styles.optionCopy}>
                <Text style={styles.facilityOptionText}>{item.name}</Text>
                <Text style={styles.optionAvailability}>{next ? `${dayLabel(next.starts_at)} · ${timeLabel(next.starts_at)}` : 'Boş saat yok'}</Text>
              </View>
              <Text style={styles.optionPrice}>{money(item.price)} <Text style={styles.optionAvailability}>/ saat</Text></Text>
            </Pressable>
          })}
      </View>
      {!sport && ranked.length > 3 && <Pressable accessibilityRole="button" aria-expanded={showFacilities}
        accessibilityLabel={showFacilities ? 'Daha az tesis göster' : 'Rezervasyon yapılabilen tüm tesisleri gör'}
        onPress={() => setShowFacilities(!showFacilities)} style={styles.showFacilities}>
        <Text style={styles.facilityOptionText}>{showFacilities ? 'Daha az' : 'Tüm tesisler'}</Text>
        <Feather name={showFacilities ? 'chevron-up' : 'chevron-down'} size={16} color={color.action} aria-hidden />
      </Pressable>}
    </View>}

    {!fixed && facilities.length === 1 && <View style={styles.singleFacility}>
      <Text accessibilityRole="header" style={styles.facilityName}>{facility.name}</Text>
      <Text style={styles.optionPrice}>{money(facility.price)} / saat</Text>
    </View>}
    <View style={styles.facilityActions}>
      {firstAvailable && <Pressable accessibilityRole="button" accessibilityLabel="İlk boş saati seç"
        onPress={() => openFirstAvailable(firstAvailable)} style={({ pressed }) => [styles.facilityAction, pressed && styles.pressed]}>
        <Feather name="clock" size={17} color={color.forest} aria-hidden />
        <Text style={styles.facilityActionText}>İlk boş saat</Text>
      </Pressable>}
      {mapKey && <Pressable accessibilityRole="button" accessibilityLabel="Konumu gör" onPress={() => openMap(mapKey)}
        style={({ pressed }) => [styles.facilityAction, styles.facilityActionQuiet, pressed && styles.pressed]}>
        <Feather name="map-pin" size={17} color={color.action} aria-hidden />
        <Text style={styles.facilityActionText} aria-hidden>Konum</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="Bu tesisteki maçlar" onPress={() => openListings(facility)}
        style={({ pressed }) => [styles.facilityAction, styles.facilityActionQuiet, pressed && styles.pressed]}>
        <Feather name="users" size={17} color={color.action} aria-hidden />
        <Text style={styles.facilityActionText} aria-hidden>Maçlar</Text>
      </Pressable>
    </View>
    {days.length === 0 ? <EmptyState icon="clock" title="Henüz rezervasyon saati yok" /> : <>
      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.heading}>Gün</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="Rezervasyon günü" style={styles.dayGrid}>
          {days.map(([id, group]) => {
            const active = currentDay === id
            const available = group.filter(slot => !slot.booked).length
            const start = group[0].starts_at
            return <Pressable key={id} accessibilityRole="radio" aria-checked={active}
              accessibilityLabel={`${dayLabel(start)}, ${available} boş saat`} onPress={() => selectDay(id)}
              style={({ pressed }) => [styles.day, fontScale > 1.25 && styles.largeDay, active && styles.dayActive, pressed && styles.pressed]}>
              <Text style={[styles.weekday, active && styles.dayOnDark]}>{weekday.format(Date.parse(start))}</Text>
              <View style={styles.dateParts}>
                <Text style={[styles.dayNumber, active && styles.dayOnDark]}>{dayNumber.format(Date.parse(start))}</Text>
                <Text style={[styles.dayCount, active && styles.dayOnDark]}>{month.format(Date.parse(start))}</Text>
              </View>
              <Text style={[styles.dayCount, active && styles.dayOnDark]}>{available ? available + ' boş' : 'Dolu'}</Text>
            </Pressable>
          })}
        </View>
      </View>
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text accessibilityRole="header" style={styles.heading}>Saat</Text>
          {canFilter ? <Pressable accessibilityRole="checkbox" aria-checked={onlyAvailable}
            onPress={() => setOnlyAvailable(current => !current)}
            style={({ pressed }) => [styles.filter, onlyAvailable && styles.filterActive, pressed && styles.pressed]}>
            <Feather name={onlyAvailable ? 'check-square' : 'square'} size={16} color={onlyAvailable ? color.surface : color.action} aria-hidden />
            <Text style={[styles.filterText, onlyAvailable && styles.filterTextActive]}>Yalnız boşlar</Text>
          </Pressable> : !availableCount && <Text style={styles.muted}>Tüm saatler dolu</Text>}
        </View>
        <View style={styles.hours} accessibilityRole="group" accessibilityLabel="Rezervasyon saatleri">
          {visibleSlots.map(slot => {
            const active = selected?.id === slot.id
            const target = alertFocusSlot === slot.id
            const tileRef = target ? onAlertTile : undefined
            const start = timeLabel(slot.starts_at)
            const end = timeLabel(endOfSlot(slot.starts_at))
            if (slot.booked && !ownSlots.has(slot.id)) {
              const following = watched.has(slot.id)
              return <Pressable key={slot.id} ref={tileRef} accessibilityRole="button" aria-pressed={following}
                accessibilityLabel={`${start} – ${end}, ${following ? 'takibi kapat' : 'Boşalınca haber ver'}`}
                disabled={!!pendingWatch} onPress={() => toggleWatch(slot.id, !following)}
                style={({ pressed }) => [styles.hour, fontScale > 1.25 && styles.largeHour, styles.booked, target && styles.alertTarget, pressed && styles.pressed]}>
                <View style={styles.hourCopy}>
                  <Text style={styles.hourStart}>{start}–{end}</Text>
                  <Text style={styles.hourEnd}>{following ? 'Dolu · boşalınca haber verilecek' : 'Dolu'}</Text>
                </View>
                <Feather name={following ? 'bell-off' : 'bell'} size={17} color={color.action} aria-hidden />
              </Pressable>
            }
            const own = slot.booked && ownSlots.has(slot.id)
            return <Pressable key={slot.id} ref={tileRef} accessibilityRole="button"
              accessibilityLabel={`${start} – ${end}, ${own ? 'senin rezervasyonun' : slot.booked ? 'dolu' : 'boş'}`}
              aria-pressed={active} aria-disabled={slot.booked} disabled={slot.booked}
              onPress={() => selectSlot(slot.id)}
              style={({ pressed }) => [styles.hour, fontScale > 1.25 && styles.largeHour, slot.booked && styles.booked,
                own && styles.own, active && styles.hourActive, pressed && styles.pressed]}>
              <View style={styles.hourCopy}>
                <Text style={styles.hourStart}>{start}–{end}</Text>
                <Text style={[styles.hourEnd, !slot.booked && styles.hourFree]}>{own ? 'Senin' : slot.booked ? 'Dolu' : 'Boş'}</Text>
              </View>
              {own ? <Feather name="check" size={18} color={color.action} accessible={false} />
                : active && <Feather name="check" size={18} color={color.ink} accessible={false} />}
            </Pressable>
          })}
        </View>
      </View>
    </>}
    <Disclosure label="İptal koşulu" icon="info"><Text style={styles.policyText}>{cancellation}</Text></Disclosure>
  </View>
}

export function BookingDock({ slot, balance, busy, onContinue, openWallet }: { slot: Slot; balance: number; busy: boolean; onContinue: () => void; openWallet: () => void }) {
  const { fontScale, width } = useWindowDimensions()
  const insufficient = balance < slot.price
  const disabled = busy || insufficient
  return <View style={styles.dock}>
    <View style={[styles.dockRow, (fontScale > 1.25 || width < 350) && styles.dockStack]}>
      <View style={styles.dockCopy}>
        <Text style={styles.dockDate}>{dayLabel(slot.starts_at)} · {timeLabel(slot.starts_at)}</Text>
        <Text style={styles.dockPrice}>{money(slot.price)}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Rezervasyonu incele"
        accessibilityState={{ disabled }} disabled={disabled} onPress={onContinue}
        style={({ pressed }) => [styles.dockButton, disabled && styles.disabled, pressed && styles.pressed]}>
        <Text style={styles.dockButtonText}>İncele</Text>
        <Feather name="arrow-right" size={18} color={color.ink} accessible={false} />
      </Pressable>
    </View>
    {insufficient && <View style={styles.dockFunds}>
      <Text accessibilityRole="alert" style={styles.dockWarning}>Yetersiz test bakiyesi · {money(balance)}</Text>
      <Pressable accessibilityRole="button" onPress={openWallet} style={styles.dockWallet}>
        <Text style={styles.dockWalletText}>Cüzdanı aç</Text>
      </Pressable>
    </View>}
  </View>
}

const styles = StyleSheet.create({
  layout: { gap: 12 },
  sportScroll: { marginHorizontal: -16, flexGrow: 0 },
  sportRow: { gap: 8, paddingHorizontal: 16 },
  sportChip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, userSelect: 'none' },
  hourChip: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, userSelect: 'none' },
  sportChipActive: { backgroundColor: color.action, borderColor: color.action },
  sportChipText: { color: color.ink, fontSize: 14, fontWeight: '700' },
  sportChipTextActive: { color: color.surface },
  facilityPicker: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: 10, overflow: 'hidden' },
  facilityOption: { paddingHorizontal: 9, paddingVertical: 9, minHeight: 59, flexDirection: 'row',
    alignItems: 'center', gap: 7, borderBottomWidth: 1, borderBottomColor: color.line },
  facilityActive: { backgroundColor: color.tint },
  facilityIcon: { backgroundColor: color.paper, width: 34, height: 34, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  optionCopy: { flex: 1, minWidth: 0, gap: 2 },
  facilityOptionText: { color: color.ink, fontSize: 14, fontWeight: '800', flexShrink: 1 },
  optionAvailability: { color: color.muted, fontSize: 12 },
  optionPrice: { maxWidth: '42%', textAlign: 'right', color: color.ink, fontSize: 13, fontWeight: '800' },
  showFacilities: { minHeight: 44, flexDirection: 'row', gap: 6, alignItems: 'center', paddingHorizontal: 10 },
  dockFunds: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  dockWallet: { minHeight: 44, justifyContent: 'center' },
  dockWalletText: { color: color.accent, fontWeight: '800' },
  facilityName: { color: color.ink, fontFamily: displayFont, fontSize: 28 },
  singleFacility: { paddingVertical: 6, gap: 2 },
  facilityActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  facilityAction: { minHeight: 48, userSelect: 'none', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, backgroundColor: color.accent, borderRadius: 8 },
  facilityActionQuiet: { backgroundColor: color.tint },
  facilityActionText: { color: color.action, fontSize: 14, fontWeight: '800' },
  policyText: { flex: 1, color: color.muted, fontSize: 13, lineHeight: 19 },
  section: { gap: 8 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  heading: { color: color.ink, fontFamily: displayFont, fontSize: 24 },
  filter: { minHeight: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, borderRadius: 8, backgroundColor: color.tint, gap: 6 },
  filterActive: { backgroundColor: color.action },
  filterText: { color: color.action, fontSize: 12, fontWeight: '800', flexShrink: 1 },
  filterTextActive: { color: color.surface },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  day: { flexBasis: '22%', flexGrow: 1, alignItems: 'center', paddingHorizontal: 5, paddingVertical: 6, gap: 1, borderWidth: 1, borderColor: color.line, borderRadius: 9, backgroundColor: color.surface },
  largeDay: { flexBasis: '45%' },
  dayActive: { backgroundColor: color.action, borderColor: color.action },
  weekday: { color: color.muted, fontSize: 12, fontWeight: '600' },
  dateParts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'baseline', columnGap: 3 },
  dayNumber: { color: color.ink, fontSize: 23, fontWeight: '800', fontVariant: ['tabular-nums'] },
  dayCount: { color: color.muted, fontSize: 11 },
  dayOnDark: { color: color.surface },
  hours: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  hour: { flexGrow: 1, flexBasis: '45%', minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 5, gap: 5, borderColor: color.line, borderWidth: 1, borderRadius: 9, backgroundColor: color.surface },
  largeHour: { flexBasis: '100%' },
  hourCopy: { flexShrink: 1 },
  hourStart: { color: color.ink, fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  hourEnd: { color: color.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  hourFree: { color: color.action, fontWeight: '700' },
  alertTarget: { borderColor: color.action },
  hourActive: { backgroundColor: color.accent, borderColor: color.action },
  booked: { backgroundColor: color.booked },
  own: { backgroundColor: color.tint, borderColor: color.action },
  muted: { color: color.muted, fontSize: 13 },
  pressed: { opacity: 0.73 },
  dock: { backgroundColor: color.forest, paddingHorizontal: 14, paddingVertical: 10, gap: 5 },
  dockRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  dockStack: { flexDirection: 'column', alignItems: 'stretch', gap: 7 },
  dockCopy: { flexShrink: 1, gap: 2 },
  dockDate: { color: color.onDark, fontSize: 12 },
  dockPrice: { color: color.surface, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  dockButton: { backgroundColor: color.accent, minHeight: 48, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 8, gap: 8, flexShrink: 1 },
  dockButtonText: { flexShrink: 1, color: color.ink, fontSize: 13, fontWeight: '800', textAlign: 'center' },
  dockWarning: { color: '#ffd1ca', fontSize: 12 },
  disabled: { opacity: 0.52 },
})
