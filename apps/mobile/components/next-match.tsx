import Feather from '@expo/vector-icons/Feather'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { dayKey, dayLabel, timeLabel, type Reservation } from '@zemin/pilot'
import { cancellationDeadline } from './reservations'
import { color } from './theme'

function countdown(startsAt: string, now: number) {
  const minutes = Math.max(1, Math.ceil((Date.parse(startsAt) - now) / 60000))
  if (minutes < 60) return `${minutes} dk sonra`
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60)
    const rest = minutes % 60
    return rest ? `${hours} sa ${rest} dk sonra` : `${hours} sa sonra`
  }
  return null
}

function when(value: string, now: number) {
  const today = dayKey(new Date(now).toISOString())
  const tomorrow = dayKey(new Date(now + 86400000).toISOString())
  const key = dayKey(value)
  const day = key === today ? 'Bugün' : key === tomorrow ? 'Yarın' : dayLabel(value)
  return `${day} ${timeLabel(value)}`
}

/** The student's next booking on top of the map: what most visits to the app are for. */
export function NextMatch({ reservation, now, mapKey, openMap, openDetails }: {
  reservation: Reservation
  now: number
  mapKey?: string | null
  openMap: (mapKey: string) => void
  openDetails: () => void
}) {
  const remaining = countdown(reservation.starts_at, now)
  const deadline = cancellationDeadline(reservation.starts_at, reservation.cancel_minutes)
  const cancellable = Date.parse(deadline) > now
  const summary = `Sıradaki maçın: ${reservation.facility_name}, ${when(reservation.starts_at, now)}${remaining ? `, ${remaining}` : ''}`

  return <View style={styles.card} accessible={false}>
    <View style={styles.copy} accessible accessibilityLabel={summary}>
      <Text style={styles.eyebrow}>Sıradaki maçın{remaining ? ` · ${remaining}` : ''}</Text>
      <Text style={styles.title} numberOfLines={1}>{reservation.facility_name}</Text>
      {/* One line each, so the card does not eat the map on small phones; the full text is in the label. */}
      <Text style={styles.meta} numberOfLines={1}>{when(reservation.starts_at, now)}</Text>
      <Text style={styles.meta} numberOfLines={1}>{cancellable ? `İptal için son: ${when(deadline, now)}` : 'İptal süresi geçti'}</Text>
    </View>
    <View style={styles.actions}>
      {mapKey && <Pressable accessibilityRole="button" accessibilityLabel={`${reservation.facility_name} haritada gör`}
        onPress={() => openMap(mapKey)} style={({ pressed }) => [styles.icon, pressed && styles.pressed]}>
        <Feather name="navigation" size={18} color={color.forest} aria-hidden />
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="Rezervasyon ayrıntısını aç"
        onPress={openDetails} style={({ pressed }) => [styles.icon, pressed && styles.pressed]}>
        <Feather name="chevron-right" size={20} color={color.forest} aria-hidden />
      </Pressable>
    </View>
  </View>
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: color.forest, borderRadius: 12, paddingVertical: 10, paddingLeft: 14, paddingRight: 8 },
  copy: { flex: 1, gap: 2 },
  eyebrow: { color: color.accent, fontSize: 12, fontWeight: '800' },
  title: { color: color.surface, fontSize: 16, fontWeight: '800' },
  meta: { color: color.surface, fontSize: 13 },
  actions: { flexDirection: 'row', gap: 6 },
  icon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.73 },
})
