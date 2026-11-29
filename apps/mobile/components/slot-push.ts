import Constants from 'expo-constants'
import { isRunningInExpoGo } from 'expo'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import type { SupabaseClient } from '@zemin/pilot'

const key = 'campus-slot-push'
const channel = 'booking-alerts'
const projectId = Constants.easConfig?.projectId ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID
export const slotPushAvailable = !!projectId && !isRunningInExpoGo()

export async function hasSlotPush(member: string) {
  const stored = await SecureStore.getItemAsync(key)
  return stored?.startsWith(member + ':') ?? false
}

export async function changeSlotPush(client: SupabaseClient, member: string, enabled: boolean) {
  const existing = await SecureStore.getItemAsync(key)
  if (!enabled) {
    if (!existing?.startsWith(member + ':')) return
    const { error } = await client.rpc('pilot_slot_device', { token_value: existing.slice(member.length + 1), enabled: false })
    if (error) throw error
    await SecureStore.deleteItemAsync(key)
    return
  }
  if (!slotPushAvailable) return
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync(channel, {
    name: 'Boş saat bildirimleri', importance: Notifications.AndroidImportance.DEFAULT,
  })
  let permission = await Notifications.getPermissionsAsync()
  if (!permission.granted && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync()
  if (!permission.granted) throw new Error('PERMISSION_DENIED')
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
  const { error } = await client.rpc('pilot_slot_device', { token_value: token, enabled: true })
  if (error) throw error
  await SecureStore.setItemAsync(key, member + ':' + token)
}

export function listenForSlotAlert(open: (slotId: string) => void) {
  const onResponse = (response: Notifications.NotificationResponse | null) => {
    const data = response?.notification.request.content.data
    if (data?.kind !== 'slot-available' || typeof data.slotId !== 'string') return
    Notifications.clearLastNotificationResponse()
    open(data.slotId)
  }
  const subscription = Notifications.addNotificationResponseReceivedListener(onResponse)
  onResponse(Notifications.getLastNotificationResponse())
  return () => subscription.remove()
}
