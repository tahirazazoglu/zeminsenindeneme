import { Pressable, StyleSheet, Text, View } from 'react-native'
import Feather from '@expo/vector-icons/Feather'
import { Link } from 'expo-router'
import { color } from './theme'

export function CampusEntry() {
  return <Link href="/campus" asChild>
    <Pressable accessibilityRole="link" accessibilityLabel="Çiftlikköy Kampüsü, 3B harita ve yaya rotaları">
      {({ pressed }) => <View style={[styles.campusEntry, pressed && styles.pressed]}>
        <View style={styles.campusIcon}>
          <Feather name="map" size={20} color={color.action} aria-hidden />
        </View>
        <View style={styles.campusCopy}>
          <Text style={styles.campusTitle}>Çiftlikköy Kampüsü</Text>
          <Text style={styles.campusNote}>3B harita ve yaya rotaları</Text>
        </View>
        <Feather name="arrow-up-right" size={20} color={color.action} aria-hidden />
      </View>}
    </Pressable>
  </Link>
}

const styles = StyleSheet.create({
  campusEntry: { backgroundColor: color.tint, minHeight: 62, padding: 9, paddingRight: 13, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  campusIcon: { width: 38, height: 38, borderColor: '#9aa991', borderWidth: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  campusCopy: { flex: 1, minWidth: 0, gap: 2 },
  campusTitle: { fontWeight: '800', fontSize: 15, color: color.ink },
  campusNote: { color: color.muted, fontSize: 13 },
  pressed: { opacity: 0.76 },
})
