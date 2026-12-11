import Feather from '@expo/vector-icons/Feather'
import type { ComponentProps } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { money, type Application, type Listing } from '@zemin/pilot'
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

const baseStyles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flexGrow: 1, flexBasis: 150, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10,
    borderRadius: 12, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
  icon: { width: 34, height: 34, borderRadius: 8, backgroundColor: color.tint, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  label: { color: color.muted, fontSize: 12, fontWeight: '700' },
  value: { color: color.ink, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.73 },
})

/** Benim · İsteklerim: matches the student joined or asked to join, each opening its match sheet. */
export function MyRequests({ applications, listings, now, labels, schedule, openMatch }: {
  applications: Application[]
  listings: Listing[]
  now: number
  labels: Record<Application['status'], string>
  schedule: (startsAt: string) => string
  openMatch: (listingId: string) => void
}) {
  const byId = new Map(listings.map(item => [item.id, item]))
  const rows = applications.filter(item => item.mine && byId.has(item.listing))
    .map(item => ({ request: item, listing: byId.get(item.listing)! }))
    .sort((a, b) => Number(Date.parse(b.listing.starts_at) > now) - Number(Date.parse(a.listing.starts_at) > now)
      || Date.parse(a.listing.starts_at) - Date.parse(b.listing.starts_at))
  if (!rows.length) return <Text style={styles.empty}>Henüz bir maça katılmadın ya da istek göndermedin.</Text>
  return <View style={styles.list}>
    {rows.map(({ request, listing }) => <Pressable key={request.id} accessibilityRole="button"
      accessibilityLabel={`${listing.facility_name}, ${schedule(listing.starts_at)}, ${labels[request.status]}`}
      onPress={() => openMatch(listing.id)} style={({ pressed }) => [styles.request, pressed && styles.pressed]}>
      <View style={styles.copy}>
        <Text style={styles.value} numberOfLines={1}>{listing.facility_name}</Text>
        <Text style={styles.label}>{schedule(listing.starts_at)}</Text>
      </View>
      <Text style={[styles.status, request.status === 'accepted' && styles.statusStrong]}>{labels[request.status]}</Text>
    </Pressable>)}
  </View>
}

const extraStyles = StyleSheet.create({
  list: { gap: 8 },
  request: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12,
    borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
  status: { color: color.muted, fontSize: 13, fontWeight: '800', backgroundColor: color.paper, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, overflow: 'hidden' },
  statusStrong: { color: color.forest, backgroundColor: color.accent },
  empty: { color: color.muted, fontSize: 15, lineHeight: 22, paddingVertical: 12 },
})
const styles = { ...baseStyles, ...extraStyles }
