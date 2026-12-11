import Feather from '@expo/vector-icons/Feather'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native'
import {
  dateTime, dayKey, dayLabel, teamMessageText, teamTemplates, timeLabel,
  type SupabaseClient, type TeamInboxItem, type TeamTemplate, type TeamThread,
} from '@zemin/pilot'
import { Button, EmptyState, IconButton } from './student-controls'
import { createStudentRequestId } from './mobile-supabase'
import type { useTeamInbox } from './use-team-inbox'
import { color, displayFont } from './theme'

const errors: Record<string, string> = {
  FORBIDDEN: 'Bu konuşmaya erişilemiyor.',
  THREAD_CLOSED: 'Bu konuşma artık yeni mesaj almıyor.',
  INVALID_MEETING_TIME: 'Seçtiğin saat geçmiş olabilir. Başka bir saat seç.',
  MESSAGE_RATE_LIMIT: 'Arka arkaya çok mesaj gönderildi. Bir dakika sonra tekrar dene.',
  THREAD_LIMIT: 'Bu konuşmanın mesaj sınırına ulaşıldı.',
}

export function TeamInbox({ inbox, open }: { inbox: ReturnType<typeof useTeamInbox>; open: (application: string) => void }) {
  if (inbox.error && !inbox.ready) return <EmptyState icon="wifi-off" title="Mesajlar yüklenemedi">
    <Button label="Yeniden dene" secondary onPress={() => void inbox.refresh()} />
  </EmptyState>
  if (!inbox.ready) return <Text accessibilityRole="status" style={styles.muted}>Mesajlar yükleniyor…</Text>
  if (!inbox.items.length) return <EmptyState icon="message-circle" title="Henüz mesaj yok" />

  return <View style={styles.inbox}>
    {inbox.items.map(item => <InboxRow key={item.application} item={item} choose={() => open(item.application)} />)}
  </View>
}

function InboxRow({ item, choose }: { item: TeamInboxItem; choose: () => void }) {
  return <Pressable accessibilityRole="button" onPress={choose} style={({ pressed }) => [styles.inboxRow, pressed && styles.pressed]}>
    <View style={styles.inboxIcon} aria-hidden><Feather name="message-circle" size={19} color={color.action} /></View>
    <View style={styles.grow}>
      <Text style={styles.person}>{item.other_name}</Text>
      <Text style={styles.muted}>{item.facility_name} · {dayLabel(item.starts_at)} {timeLabel(item.starts_at)}</Text>
      <Text numberOfLines={2} style={styles.message}>{item.last_mine ? 'Sen · ' : ''}{teamMessageText(item.last_template, item.last_proposed_at, item.starts_at)}</Text>
    </View>
    {item.unread > 0 ? <Text style={styles.unread}>{item.unread} yeni</Text>
      : <Feather name="chevron-right" size={17} color={color.action} aria-hidden />}
  </Pressable>
}

function meetingChoices(startsAt: string, now: number) {
  const start = Date.parse(startsAt)
  return Array.from({ length: 9 }, (_, index) => start - (8 - index) * 15 * 60_000)
    .filter(at => at > now).map(at => new Date(at).toISOString())
}

export function TeamConversation({ client, application, close, onRead }: {
  client: SupabaseClient; application: string; close: () => void; onRead: () => Promise<void>
}) {
  const [thread, setThread] = useState<TeamThread>()
  const [template, setTemplate] = useState<TeamTemplate>('meet_at')
  const [time, setTime] = useState<string>()
  const [loadingError, setLoadingError] = useState('')
  const [sendError, setSendError] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const request = useRef(0)
  const lastSeen = useRef<number>(0)
  const retry = useRef<{ key: string; id: string }>(undefined)
  const now = Date.now()
  const times = thread ? meetingChoices(thread.starts_at, now) : []
  const timed = teamTemplates[template].timed
  const selectedTime = time && times.includes(time) ? time : undefined
  const writable = thread?.writable && Date.parse(thread.starts_at) > now

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const serial = ++request.current
    const query = client.rpc('pilot_read_team_thread', { application_id: application })
    if (signal) query.abortSignal(signal)
    const { data, error } = await query
    if (signal?.aborted || serial !== request.current) return
    if (error || !data) {
      setLoadingError(errors[error?.message ?? ''] ?? 'Konuşma güncellenemedi. Tekrar dene.')
      return
    }
    setLoadingError('')
    const current = data as TeamThread
    setThread(current)
    const latest = current.messages.at(-1)?.id ?? 0
    if (latest !== lastSeen.current) {
      lastSeen.current = latest
      void onRead()
    }
  }, [application, client, onRead])

  useEffect(() => {
    const abort = new AbortController()
    const active = () => { if (AppState.currentState !== 'background') void refresh(abort.signal) }
    active()
    const timer = setInterval(active, 10_000)
    const listener = AppState.addEventListener('change', state => { if (state === 'active') active() })
    return () => { abort.abort(); listener.remove(); clearInterval(timer); request.current += 1 }
  }, [refresh])

  async function send() {
    if (sending.current || !writable || (timed && !selectedTime)) return
    sending.current = true
    setBusy(true)
    setSendError('')
    const timestamp = timed ? selectedTime ?? null : null
    const key = JSON.stringify([template, timestamp])
    if (retry.current?.key !== key) retry.current = { key, id: createStudentRequestId() }

    try {
      const { error } = await client.rpc('pilot_send_team_message', {
        application_id: application, message_template: template, proposed_time: timestamp, request_id: retry.current.id,
      })
      if (error) {
        const message = errors[error.message]
        if (message) retry.current = undefined
        setSendError(message ?? 'Sonuç alınamadı. Aynı mesajı yeniden gönderebilirsin.')
        if (error.message === 'THREAD_CLOSED') await refresh()
        return
      }
      retry.current = undefined
      setTime(undefined)
      await refresh()
    } catch {
      setSendError('Bağlantı kurulamadı. Aynı mesajı yeniden gönderebilirsin.')
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return <View style={styles.stack}>
    <View style={styles.conversationHeader}>
      <IconButton icon="arrow-left" label="Konuşmayı kapat" onPress={close} />
      {thread && <View style={styles.grow}>
        <Text accessibilityRole="header" style={styles.contextName}>{thread.other_name}</Text>
        <Text style={styles.muted}>{thread.facility_name} · {dateTime(thread.starts_at)}</Text>
      </View>}
    </View>
    {!thread ? (loadingError ? <EmptyState icon="wifi-off" title="Konuşma açılamadı" description={loadingError}>
      <Button label="Yeniden dene" secondary onPress={() => void refresh()} />
    </EmptyState> : <Text accessibilityRole="status" style={styles.muted}>Konuşma yükleniyor…</Text>) : <>
      {loadingError !== '' && <Text accessibilityRole="alert" style={styles.error}>{loadingError}</Text>}
      {thread.messages.length > 0 && <View style={styles.history} accessibilityRole="group" accessibilityLabel="Gönderilen mesajlar">
        {thread.messages.map(message => <View key={message.id} style={[styles.bubble, message.mine && styles.mine]}>
          <Text style={styles.message}>{teamMessageText(message.template, message.proposed_at, thread.starts_at)}</Text>
          <Text style={styles.muted}>{message.mine ? 'Sen' : thread.other_name} · {dateTime(message.created_at)}</Text>
        </View>)}
      </View>}
      {writable ? <View style={styles.compose}>
        <Text accessibilityRole="header" style={styles.heading}>Hazır mesaj</Text>
        <View accessibilityRole="group" accessibilityLabel="Hazır mesajlar" style={styles.choices}>
          {(Object.keys(teamTemplates) as TeamTemplate[]).map(id => <Choice key={id} label={teamTemplates[id].label}
            selected={id === template} disabled={busy} choose={() => { setTemplate(id); setSendError('') }} />)}
        </View>
        {timed && <>
          <Text style={styles.person}>Saat</Text>
          {times.length ? <View accessibilityRole="group" accessibilityLabel="Buluşma saatleri" style={styles.choices}>
            {times.map(at => <Choice key={at} label={dayKey(at) === dayKey(thread.starts_at) ? timeLabel(at) : dayLabel(at) + ' ' + timeLabel(at)}
              selected={selectedTime === at} disabled={busy} choose={() => { setTime(at); setSendError('') }} />)}
          </View> : <Text style={styles.muted}>Seçilebilecek ileri bir saat kalmadı.</Text>}
        </>}
        {(!timed || selectedTime) && <View style={styles.preview}>
          <Text style={styles.message}>{teamMessageText(template, selectedTime ?? null, thread.starts_at)}</Text>
        </View>}
        {!!sendError && <Text accessibilityRole="alert" style={styles.error}>{sendError}</Text>}
        {timed && !selectedTime && !busy && <Text style={styles.muted}>Göndermek için önce bir saat seç.</Text>}
        <Button label={busy ? 'Gönderiliyor…' : 'Mesaj gönder'} disabled={busy || (timed && !selectedTime)} onPress={() => void send()} />
      </View> : <Text style={styles.muted}>Konuşma kapalı.</Text>}
    </>}
  </View>
}

function Choice({ label, selected, disabled, choose }: { label: string; selected: boolean; disabled: boolean; choose: () => void }) {
  return <Pressable accessibilityRole="button" aria-pressed={selected} disabled={disabled}
    style={[styles.choice, selected && styles.activeChoice]} onPress={choose}>
    <Text style={styles.choiceText}>{label}</Text>
  </Pressable>
}

const styles = StyleSheet.create({
  stack: { gap: 11 },
  inbox: { borderTopWidth: 1, borderColor: color.line },
  inboxRow: { flexDirection: 'row', alignItems: 'center', minHeight: 72, gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderColor: color.line },
  inboxIcon: { width: 38, height: 38, borderRadius: 8, backgroundColor: color.tint, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1, minWidth: 0, gap: 3 },
  person: { color: color.ink, fontWeight: '800', fontSize: 15 },
  muted: { color: color.muted, fontSize: 13, lineHeight: 19 },
  message: { color: color.ink, fontSize: 15, lineHeight: 21 },
  unread: { color: color.ink, backgroundColor: color.accent, borderRadius: 7, paddingHorizontal: 6, paddingVertical: 3, fontSize: 12, fontWeight: '800' },
  pressed: { opacity: .7 },
  conversationHeader: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingBottom: 9, borderBottomWidth: 1, borderColor: color.line },
  contextName: { color: color.ink, fontFamily: displayFont, fontSize: 27 },
  history: { gap: 7 },
  bubble: { alignSelf: 'flex-start', maxWidth: '91%', gap: 3, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, padding: 10, borderRadius: 9 },
  mine: { alignSelf: 'flex-end', backgroundColor: color.tint },
  compose: { gap: 9, borderTopWidth: 1, borderColor: color.line, paddingTop: 10 },
  heading: { color: color.ink, fontFamily: displayFont, fontSize: 24 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { minHeight: 44, justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: color.line, paddingHorizontal: 8 },
  activeChoice: { borderColor: color.action, backgroundColor: color.tint },
  choiceText: { color: color.ink, fontSize: 13, fontWeight: '700' },
  preview: { backgroundColor: color.surface, padding: 10, gap: 3, borderRadius: 8 },
  error: { color: color.danger, fontSize: 14, lineHeight: 20 },
})
