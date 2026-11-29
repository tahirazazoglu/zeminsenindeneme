import Feather from '@expo/vector-icons/Feather'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { campusFacilities, type Sport } from '../campus/campus-routes'
import type { CampusBookingLink } from '../campus/campus-links'
import { color, displayFont } from './theme'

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
          <Text style={styles.filterText}>{item ? sports[item] : 'Tümü'}</Text>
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
              <Text style={styles.name}>{facility.name}</Text>
              <Feather name={showDetails ? 'chevron-up' : 'chevron-down'} size={16} color={color.muted} aria-hidden />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={facility.name + ', haritada gör'} onPress={() => openMap(facility.id)}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
              <Feather name="map-pin" size={19} color={color.action} aria-hidden />
            </Pressable>
            {booking && <Pressable accessibilityRole="button" accessibilityLabel={facility.name + ', rezervasyon saatleri'} onPress={() => reserve(booking)}
              style={({ pressed }) => [styles.action, styles.booking, pressed && styles.pressed]}>
              <Feather name="calendar" size={19} color={color.action} aria-hidden />
            </Pressable>}
          </View>
          {showDetails && <Text style={styles.description}>{facility.description}{facility.approximate ? ' · Yaklaşık konum' : ''}</Text>}
        </View>
      })}
    </View>
  </View>
}

const styles = StyleSheet.create({
  content: { gap: 9 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: { flexBasis: '30%', flexGrow: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: color.line, paddingHorizontal: 5, paddingVertical: 4, borderRadius: 8 },
  filterActive: { borderColor: color.action, backgroundColor: color.tint },
  filterText: { color: color.ink, fontWeight: '700', fontSize: 13, textAlign: 'center' },
  list: { borderTopWidth: 1, borderColor: color.line },
  facility: { paddingVertical: 8, borderBottomWidth: 1, borderColor: color.line },
  facilityRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  label: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  name: { flexShrink: 1, color: color.ink, fontFamily: displayFont, fontSize: 23 },
  description: { color: color.body, fontSize: 14, lineHeight: 20, paddingVertical: 6 },
  action: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
  booking: { backgroundColor: color.tint },
  pressed: { opacity: .72 },
})
