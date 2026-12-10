import Feather from '@expo/vector-icons/Feather'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { campusFacilities, type Sport } from '../campus/campus-routes'
import type { CampusBookingLink } from '../campus/campus-links'
import { color } from './theme'

const sports: Record<Sport, string> = {
  football: 'Halı saha', tennis: 'Tenis', basketball: 'Basketbol', running: 'Atletizm', swimming: 'Yüzme',
}

export default function CampusFacilityDirectory({ links, openMap, reserve, sport, selectSport }: {
  links: CampusBookingLink[]
  openMap: (id: string) => void
  reserve: (id: string) => void
  sport?: Sport
  selectSport: (sport?: Sport) => void
}) {
  const [expanded, setExpanded] = useState<string>()
  const reservations = new Map(links.map(link => [link.map_key, link.facility_id]))
  const visible = campusFacilities.filter(facility => !sport || facility.category === sport)
    .sort((a, b) => Number(reservations.has(b.id)) - Number(reservations.has(a.id)))

  return <View style={styles.content}>
    <View accessibilityRole="group" accessibilityLabel="Spor dalı filtresi" style={styles.filters}>
      {([undefined, ...Object.keys(sports)] as (Sport | undefined)[]).map(item =>
        <Pressable key={item ?? 'all'} accessibilityRole="button" aria-pressed={sport === item}
          onPress={() => selectSport(item)} style={[styles.filter, sport === item && styles.filterActive]}>
          <Text style={[styles.filterText, sport === item && styles.filterTextActive]}>{item ? sports[item] : 'Tümü'}</Text>
        </Pressable>)}
    </View>
    <View style={styles.list}>
      {visible.map(facility => {
        const booking = reservations.get(facility.id)
        const showDetails = expanded === facility.id
        return <View key={facility.id} style={styles.facility}>
          <View style={styles.facilityRow}>
            <Pressable accessibilityRole="button" accessibilityLabel={facility.name} aria-expanded={showDetails}
              onPress={() => setExpanded(showDetails ? undefined : facility.id)} style={({ pressed }) => [styles.label, pressed && styles.pressed]}>
              <View style={styles.copy}>
                <Text style={styles.name}>{facility.name}</Text>
                <Text style={styles.meta}>{sports[facility.category]}{booking ? '' : ' · Rezervasyon yok'}</Text>
              </View>
              <Feather name={showDetails ? 'chevron-up' : 'chevron-down'} size={16} color={color.muted} aria-hidden />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={facility.name + ', haritada gör'} onPress={() => openMap(facility.id)}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
              <Feather name="map-pin" size={19} color={color.action} aria-hidden />
            </Pressable>
            {booking && <Pressable accessibilityRole="button" accessibilityLabel={facility.name + ', rezervasyon saatleri'} onPress={() => reserve(booking)}
              style={({ pressed }) => [styles.booking, pressed && styles.pressed]}>
              <Feather name="calendar" size={16} color={color.surface} aria-hidden />
              <Text style={styles.bookingText} aria-hidden>Saat seç</Text>
            </Pressable>}
          </View>
          {showDetails && <Text style={styles.description}>{facility.description}{facility.approximate ? ' · Yaklaşık konum' : ''}</Text>}
        </View>
      })}
    </View>
  </View>
}

const styles = StyleSheet.create({
  content: { gap: 12 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.line,
    paddingHorizontal: 14, borderRadius: 22, userSelect: 'none' },
  filterActive: { borderColor: color.action, backgroundColor: color.action },
  filterText: { color: color.ink, fontWeight: '700', fontSize: 14 },
  filterTextActive: { color: color.surface },
  list: { borderTopWidth: 1, borderColor: color.line },
  facility: { paddingVertical: 6, borderBottomWidth: 1, borderColor: color.line },
  facilityRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  label: { flex: 1, minWidth: 0, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  copy: { flexShrink: 1, gap: 2 },
  name: { color: color.ink, fontSize: 17, fontWeight: '800', letterSpacing: -.2 },
  meta: { color: color.muted, fontSize: 13 },
  description: { color: color.body, fontSize: 14, lineHeight: 20, paddingBottom: 8, maxWidth: 560 },
  action: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
  booking: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 20,
    backgroundColor: color.action, userSelect: 'none' },
  bookingText: { color: color.surface, fontSize: 14, fontWeight: '800' },
  pressed: { opacity: .72 },
})
