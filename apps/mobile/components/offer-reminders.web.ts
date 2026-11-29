import type { CampusOffer } from '@zemin/pilot'
import { saveCalendar } from './save-calendar'

export const reminderIsCalendar = true

export async function refreshReminders(_member: string | null, _valid: Map<string, string> | undefined): Promise<string[]> {
  return []
}

export async function setOfferReminder(offer: CampusOffer, _member: string, at: number | null) {
  if (at === null || at <= Date.now()) throw new Error('TOO_LATE')
  await saveCalendar('kampus-firsati.ics', {
    uid: offer.id + '@zeminsenin.app',
    title: offer.title + ' · ' + offer.business_name,
    start: at,
    end: at + 300000,
    description: 'Kampanya bitişi: ' + offer.ends_at + '\n' + offer.address,
    alarm: 'Kampüs fırsatı yakında bitiyor',
  })
}

export function listenForOfferReminder(_onOpen: (owner: string, offerId: string) => void) {
  return () => {}
}
