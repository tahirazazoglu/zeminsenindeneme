import type { CampusOffer } from '@zemin/pilot'

export const reminderIsCalendar = true

export async function refreshReminders(_member: string | null, _valid: Map<string, string> | undefined): Promise<string[]> {
  return []
}

function calendarText(value: string) {
  return value.replaceAll('\\', '\\\\').replace(/\r?\n|\r/g, '\\n').replace(/[;,]/g, '\\$&')
}

const stamp = (value: number) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

export async function setOfferReminder(offer: CampusOffer, _member: string, at: number | null) {
  if (at === null || at <= Date.now()) throw new Error('TOO_LATE')
  const event = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Zemin Senin//Kampus Firsatlari//TR',
    'BEGIN:VEVENT', 'UID:' + offer.id + '@zeminsenin.app',
    'DTSTAMP:' + stamp(Date.now()), 'DTSTART:' + stamp(at), 'DTEND:' + stamp(at + 300000),
    'SUMMARY:' + calendarText(offer.title + ' · ' + offer.business_name),
    'DESCRIPTION:' + calendarText('Kampanya bitişi: ' + offer.ends_at + '\n' + offer.address),
    'BEGIN:VALARM', 'TRIGGER:PT0S', 'ACTION:DISPLAY', 'DESCRIPTION:Kampüs fırsatı yakında bitiyor',
    'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n')
  const url = URL.createObjectURL(new Blob([event], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'kampus-firsati.ics'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function listenForOfferReminder(_onOpen: (owner: string, offerId: string) => void) {
  return () => {}
}
