import Constants, { ExecutionEnvironment } from 'expo-constants'
import { formatCalendarEvent, type CalendarEvent } from './calendar-event'

export async function saveCalendar(filename: string, event: CalendarEvent, preferEditor = false) {
  if (preferEditor && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient) {
    try {
      const { createEventInCalendarAsync } = await import('expo-calendar/legacy')
      await createEventInCalendarAsync({
        title: event.title,
        startDate: new Date(event.start),
        endDate: new Date(event.end),
        location: event.location,
      })
      return
    } catch {
      // Devices without an available calendar editor can still open the file.
    }
  }
  const [{ File, Paths }, { isAvailableAsync, shareAsync }] = await Promise.all([
    import('expo-file-system'),
    import('expo-sharing'),
  ])
  if (!await isAvailableAsync()) throw new Error('CALENDAR_SHARE_UNAVAILABLE')
  const file = new File(Paths.cache, filename)
  await file.write(formatCalendarEvent(event))
  await shareAsync(file.uri, { mimeType: 'text/calendar', UTI: 'com.apple.ical.ics', dialogTitle: 'Takvim dosyasını aç' })
}
