import { useRef, useState } from 'react'
import { Platform, StyleSheet, Text } from 'react-native'
import { endOfSlot } from '@zemin/pilot'
import { saveCalendar } from './save-calendar'
import { color } from './theme'

const calendarDetails = {
  reservation: { filename: 'zemin-senin-rezervasyon.ics', label: 'Zemin Senin' },
  team: { filename: 'zemin-senin-takim-etkinligi.ics', label: 'Takım etkinliği' },
}

type CalendarSlot = { id: string; starts_at: string; facility_name: string }
type Feedback = { id: string; status: 'ready' | 'error' }

export function useSlotCalendar(kind: keyof typeof calendarDetails) {
  const running = useRef(false)
  const [pending, setPending] = useState<string>()
  const [feedback, setFeedback] = useState<Feedback>()

  async function exportSlot(item: CalendarSlot, onCampus: boolean) {
    const start = Date.parse(item.starts_at)
    if (running.current || !Number.isFinite(start) || start <= Date.now()) return
    running.current = true
    setPending(item.id)
    setFeedback(undefined)
    const { filename, label } = calendarDetails[kind]
    try {
      await saveCalendar(filename, {
        uid: `${kind}-${item.id}@zeminsenin.app`,
        title: `${item.facility_name} · ${label}`,
        start,
        end: Date.parse(endOfSlot(item.starts_at)),
        location: onCampus ? item.facility_name + ', Mersin Üniversitesi Çiftlikköy Kampüsü' : item.facility_name,
      }, true)
      if (Platform.OS === 'web') setFeedback({ id: item.id, status: 'ready' })
    } catch {
      setFeedback({ id: item.id, status: 'error' })
    } finally {
      running.current = false
      setPending(undefined)
    }
  }

  return { exportSlot, pending, feedback }
}

export function CalendarFeedback({ id, feedback }: { id: string; feedback?: Feedback }) {
  if (feedback?.id !== id) return null
  const failed = feedback.status === 'error'
  return <Text role={failed ? 'alert' : 'status'} accessibilityLiveRegion="polite"
    style={[styles.feedback, failed && styles.error]}>
    {failed ? 'Takvim kaydı açılamadı. Tekrar dene.' : 'Takvim dosyası hazır.'}
  </Text>
}

const styles = StyleSheet.create({
  feedback: { color: color.muted, fontSize: 13, lineHeight: 19 },
  error: { color: color.danger },
})
