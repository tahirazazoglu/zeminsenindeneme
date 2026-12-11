import Feather from '@expo/vector-icons/Feather'
import type { ComponentProps } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { money } from '@zemin/pilot'
import { color } from './theme'

/** Top of Benim: the student's balance and their matches, one tap from the wallet and Maçlarım. */
export function MySummary({ balance, matches, openWallet, openMatches }: {
  balance: number
  // Matches the student is in, waiting for, or organising.
  matches: number
  openWallet: () => void
  openMatches: () => void
}) {
  return <View style={styles.row}>
    <Tile icon="credit-card" label="Bakiye" value={money(balance)} hint="Cüzdanı aç" onPress={openWallet} />
    <Tile icon="users" label="Maçlarım" value={matches ? `${matches} aktif` : 'Henüz yok'} hint="Maçlarımı aç" onPress={openMatches} />
  </View>
}

function Tile({ icon, label, value, hint, onPress }: {
  icon: ComponentProps<typeof Feather>['name']; label: string; value: string; hint: string; onPress: () => void
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityHint={hint} onPress={onPress}
    style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
    <View style={styles.icon} aria-hidden><Feather name={icon} size={18} color={color.action} /></View>
    <View style={styles.copy}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{value}</Text>
    </View>
  </Pressable>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flexGrow: 1, flexBasis: 150, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10,
    borderRadius: 12, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
  icon: { width: 34, height: 34, borderRadius: 8, backgroundColor: color.tint, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  label: { color: color.muted, fontSize: 12, fontWeight: '700' },
  value: { color: color.ink, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.73 },
})
