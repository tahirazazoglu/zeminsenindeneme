export type CalendarEvent = {
  uid: string
  title: string
  start: number
  end: number
  location?: string
  description?: string
  alarm?: string
}

function calendarText(value: string) {
  return value.replaceAll('\\', '\\\\').replace(/\r?\n|\r/g, '\\n').replace(/[;,]/g, '\\$&')
}

const stamp = (value: number) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

function foldLine(line: string) {
  let bytes = 0
  let folded = ''
  for (const character of line) {
    const point = character.codePointAt(0) ?? 0
    const size = point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4
    if (bytes + size > 75) {
      folded += '\r\n '
      bytes = 1
    }
    folded += character
    bytes += size
  }
  return folded
}

export function formatCalendarEvent(event: CalendarEvent, now = Date.now()) {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Zemin Senin//Takvim//TR',
    'BEGIN:VEVENT', 'UID:' + calendarText(event.uid), 'DTSTAMP:' + stamp(now),
    'DTSTART:' + stamp(event.start), 'DTEND:' + stamp(event.end), 'SUMMARY:' + calendarText(event.title),
    ...(event.location ? ['LOCATION:' + calendarText(event.location)] : []),
    ...(event.description ? ['DESCRIPTION:' + calendarText(event.description)] : []),
    ...(event.alarm ? ['BEGIN:VALARM', 'TRIGGER:PT0S', 'ACTION:DISPLAY',
      'DESCRIPTION:' + calendarText(event.alarm), 'END:VALARM'] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(foldLine).join('\r\n')
}
