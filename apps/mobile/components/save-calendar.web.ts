import { formatCalendarEvent, type CalendarEvent } from './calendar-event'

export async function saveCalendar(filename: string, event: CalendarEvent, _preferEditor = false) {
  const url = URL.createObjectURL(new Blob([formatCalendarEvent(event)], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
