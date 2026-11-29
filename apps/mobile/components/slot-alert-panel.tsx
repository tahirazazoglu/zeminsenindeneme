import Feather from '@expo/vector-icons/Feather'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { dateTime, type SupabaseClient } from '@zemin/pilot'
import { changeSlotPush, hasSlotPush, slotPushAvailable } from './slot-push'
import { Button } from './student-controls'
import type { useSlotAlerts } from './use-slot-alerts'
import { color } from './theme'

export function SlotAlertPanel({ alerts, member, client, openSlot }: {
  alerts: ReturnType<typeof useSlotAlerts>; member: string; client: SupabaseClient; openSlot: (slot: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushError, setPushError] = useState('')
  useEffect(() => {
    if (!slotPushAvailable) return
    let active = true
    void hasSlotPush(member).then(value => { if (active) setPushEnabled(value) }).catch(() => {})
    return () => { active = false }
  }, [member])

  async function togglePush() {
    if (pushBusy) return
    setPushBusy(true)
    setPushError('')
    try {
      await changeSlotPush(client, member, !pushEnabled)
      setPushEnabled(!pushEnabled)
    } catch (error) {
      setPushError(error instanceof Error && error.message === 'PERMISSION_DENIED'
        ? 'Cihaz ayarlarından bildirimlere izin ver.' : 'Cihaz bildirimi ayarlanamadı. Yeniden dene.')
    } finally {
      setPushBusy(false)
    }
  }

  if (!alerts.items.length && !alerts.failure && !slotPushAvailable) return null
  return <View style={styles.panel}>
    <Pressable accessibilityRole="button" aria-expanded={expanded} onPress={() => {
      setExpanded(!expanded)
      if (!expanded) void alerts.refresh()
    }} style={styles.header}>
      <Feather name="bell" size={18} color={color.action} aria-hidden />
      <Text style={styles.title}>Boş saat bildirimleri</Text>
      {alerts.unread > 0 && <Text style={styles.badge}>{alerts.unread} yeni</Text>}
      <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={17} color={color.action} aria-hidden />
    </Pressable>
    {!!alerts.failure && <Text accessibilityRole="alert" style={styles.error}>{alerts.failure}</Text>}
    {expanded && <View style={styles.content}>
      {!alerts.items.length && <Text style={styles.meta}>Takip ettiğin saat yok.</Text>}
      {alerts.items.map(alert => <View style={styles.alert} key={alert.slot_id}>
        <View style={styles.grow}>
          <Text style={styles.name}>{alert.facility_name}</Text>
          <Text style={styles.meta}>{dateTime(alert.starts_at)} · {alert.available ? 'Müsait' : alert.opened_at ? 'Yeniden dolu' : 'Takipte'}</Text>
        </View>
        {alert.opened_at && <Button secondary label={alert.available ? 'Saati aç' : 'Saati gör'} onPress={() => openSlot(alert.slot_id)} />}
        <Pressable accessibilityRole="button" accessibilityLabel={alert.facility_name + ', takibi kaldır'}
          disabled={!!alerts.pending} onPress={() => void alerts.change(alert.slot_id, false)} style={styles.remove}>
          <Feather name="x" size={16} color={color.action} aria-hidden />
        </Pressable>
      </View>)}
      {slotPushAvailable && <Button secondary disabled={pushBusy} label={pushEnabled ? 'Cihaz bildirimini kapat' : 'Cihaz bildirimini aç'}
        onPress={() => void togglePush()} />}
      {!!pushError && <Text accessibilityRole="alert" style={styles.error}>{pushError}</Text>}
    </View>}
  </View>
}

const styles = StyleSheet.create({
  panel: { backgroundColor: color.surface, borderRadius: 10, borderColor: color.line, borderWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, minHeight: 48 },
  title: { flex: 1, color: color.ink, fontWeight: '800', fontSize: 15 },
  badge: { color: color.forest, backgroundColor: color.accent, borderRadius: 6, padding: 4, fontSize: 12, fontWeight: '800' },
  content: { paddingHorizontal: 11, paddingBottom: 11, gap: 8 },
  alert: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, paddingTop: 8, borderTopWidth: 1, borderColor: color.line },
  grow: { flex: 1, minWidth: 100 },
  name: { color: color.ink, fontWeight: '800' },
  meta: { color: color.muted, fontSize: 13 },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  error: { color: color.danger, fontSize: 13, paddingHorizontal: 9, paddingBottom: 7 },
})
