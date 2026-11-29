import Feather from '@expo/vector-icons/Feather'
import { useEffect, useRef, type ComponentRef } from 'react'
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { dayLabel, endOfSlot, money, timeLabel, type Slot } from '@zemin/pilot'
import { Button } from './student-controls'
import { color } from './theme'

export type AlternativeStatus = 'loading' | 'ready' | 'error'

export function nearestAvailableSlots(slots: Slot[], requested: Slot, now: number) {
  const target = Date.parse(requested.starts_at)
  return slots
    .filter(slot => slot.facility === requested.facility && slot.id !== requested.id && slot.published && !slot.booked)
    .map(slot => ({ slot, start: Date.parse(slot.starts_at) }))
    .filter(({ start }) => start > now)
    .sort((a, b) => Math.abs(a.start - target) - Math.abs(b.start - target) || a.start - b.start)
    .slice(0, 3)
    .map(({ slot }) => slot)
}

export function ReservationAlternatives({ slots, status, busy, choose, reload, close }: {
  slots: Slot[]
  status: AlternativeStatus
  busy: boolean
  choose: (slot: Slot) => void
  reload: () => void
  close: () => void
}) {
  const first = useRef<ComponentRef<typeof Pressable>>(null)
  const hasSlots = slots.length > 0
  useEffect(() => {
    if (Platform.OS !== 'web' || status !== 'ready' || busy || !hasSlots) return
    const frame = requestAnimationFrame(() => first.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [status, busy, hasSlots])

  return <>
    {status === 'loading' ? <View style={styles.statusRow}>
      <ActivityIndicator color={color.action} />
      <Text role="status" accessibilityLiveRegion="polite" style={styles.message}>Boş saatler güncelleniyor…</Text>
    </View> : status === 'error' ? <>
      <Text role="alert" style={styles.message}>Boş saatler yüklenemedi.</Text>
      <Button label="Tekrar dene" onPress={reload} disabled={busy} />
    </> : !hasSlots ? <Text role="status" accessibilityLiveRegion="polite" style={styles.message}>Bu tesiste başka boş saat yok.</Text>
      : <View accessibilityRole="group" accessibilityLabel="Yakın boş saatler" style={styles.slots}>
        {slots.map((slot, index) => {
          const day = dayLabel(slot.starts_at)
          const hours = `${timeLabel(slot.starts_at)}–${timeLabel(endOfSlot(slot.starts_at))}`
          const price = money(slot.price)
          return <Pressable key={slot.id} ref={index === 0 ? first : undefined} accessibilityRole="button"
            accessibilityLabel={`${day}, ${hours}, ${price}`} disabled={busy} onPress={() => choose(slot)}
            style={({ pressed }) => [styles.slot, pressed && styles.pressed]}>
            <View style={styles.slotCopy}>
              <Text style={styles.day}>{day}</Text>
              <Text style={styles.hours}>{hours}</Text>
            </View>
            <Text style={styles.price}>{price}</Text>
            <Feather name="chevron-right" size={16} color={color.action} aria-hidden />
          </Pressable>
        })}
      </View>}
    <Button secondary label="Saatlere dön" onPress={close} disabled={busy} />
  </>
}

const styles = StyleSheet.create({
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  message: { flexShrink: 1, color: color.body, fontSize: 14 },
  slots: { borderTopWidth: 1, borderColor: color.line },
  slot: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54, paddingVertical: 8,
    borderBottomWidth: 1, borderColor: color.line },
  slotCopy: { flex: 1, minWidth: 0 },
  day: { fontSize: 12, color: color.muted },
  hours: { fontSize: 15, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  price: { flexShrink: 1, color: color.action, fontWeight: '700', fontVariant: ['tabular-nums'] },
  pressed: { opacity: .68 },
})
