import * as api from 'expo-notifications'
import type { CampusOffer } from '@zemin/pilot'

const marker = 'campus-offer-reminder'
const channel = 'campus-offers'
function installNotificationHandler() {
  api.setNotificationHandler({
    handleNotification: async notification => {
      const kind = notification.request.content.data?.kind
      const show = kind === marker || kind === 'slot-available'
      return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: false, shouldSetBadge: false }
    },
  })
}

export const reminderIsCalendar = false

export async function refreshReminders(member: string | null, valid: Map<string, string> | undefined) {
  const existing = await api.getAllScheduledNotificationsAsync()
  const active: string[] = []
  await Promise.all(existing.map(async item => {
    const { kind, offerId, owner, endsAt } = item.content.data ?? {}
    if (kind !== marker || typeof offerId !== 'string') return
    if (owner !== member || (valid && valid.get(offerId) !== endsAt)) {
      await api.cancelScheduledNotificationAsync(item.identifier)
    } else active.push(offerId)
  }))
  return active
}

export async function setOfferReminder(offer: CampusOffer, member: string, at: number | null) {
  const identifier = marker + ':' + member + ':' + offer.id
  if (at === null) {
    await api.cancelScheduledNotificationAsync(identifier)
    return
  }

  await api.setNotificationChannelAsync(channel, { name: 'Kampüs fırsatları', importance: api.AndroidImportance.DEFAULT })
  let permission = await api.getPermissionsAsync()
  if (!permission.granted && permission.canAskAgain) permission = await api.requestPermissionsAsync()
  if (!permission.granted) throw new Error('PERMISSION_DENIED')
  if (at <= Date.now()) throw new Error('TOO_LATE')
  await api.scheduleNotificationAsync({
    identifier,
    content: {
      title: 'Kaydettiğin fırsat yakında bitiyor',
      body: offer.title + ' · ' + offer.business_name,
      data: { kind: marker, owner: member, offerId: offer.id, endsAt: offer.ends_at },
    },
    trigger: { type: api.SchedulableTriggerInputTypes.DATE, date: at, channelId: channel },
  })
}


export function listenForOfferReminder(onOpen: (owner: string, offerId: string) => void) {
  installNotificationHandler()
  const open = (response: ReturnType<typeof api.getLastNotificationResponse>) => {
    const data = response?.notification.request.content.data
    if (data?.kind !== marker || typeof data.owner !== 'string' || typeof data.offerId !== 'string') return
    api.clearLastNotificationResponse()
    onOpen(data.owner, data.offerId)
  }
  const subscription = api.addNotificationResponseReceivedListener(open)
  open(api.getLastNotificationResponse())
  return () => subscription.remove()
}
