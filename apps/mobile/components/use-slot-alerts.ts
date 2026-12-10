import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import type { SlotAlert, SupabaseClient } from '@zemin/pilot'

const empty: SlotAlert[] = []

export function useSlotAlerts(client: SupabaseClient | null, member: string | null) {
  const [snapshot, setSnapshot] = useState<{ member: string; items: SlotAlert[] }>()
  const [failure, setFailure] = useState('')
  const [pending, setPending] = useState<string>()
  const running = useRef(false)
  const revision = useRef(0)
  const items = snapshot && snapshot.member === member ? snapshot.items : empty

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!client || !member) return
    const version = ++revision.current
    const query = client.rpc('pilot_slot_alerts')
    if (signal) query.abortSignal(signal)
    const { data, error } = await query
    if (signal?.aborted || revision.current !== version) return
    if (error || !Array.isArray(data)) {
      setFailure('Boş saat bildirimleri yüklenemedi. Yeniden dene.')
      return
    }
    setSnapshot(current => current?.member === member && JSON.stringify(current.items) === JSON.stringify(data)
      ? current : { member, items: data as SlotAlert[] })
    setFailure('')
  }, [client, member])

  useEffect(() => {
    if (!client || !member) return
    const abort = new AbortController()
    const active = () => { if (AppState.currentState !== 'background') void refresh(abort.signal) }
    active()
    const timer = setInterval(active, 15_000)
    const listener = AppState.addEventListener('change', state => { if (state === 'active') active() })
    return () => { abort.abort(); clearInterval(timer); listener.remove(); revision.current += 1 }
  }, [client, member, refresh])

  async function change(id: string, enabled: boolean) {
    if (!client || !member || running.current) return
    running.current = true
    setPending(id)
    setFailure('')
    try {
      const { error } = await client.rpc('pilot_set_slot_watch', { slot_id: id, enabled })
      if (error) {
        setFailure(error.message === 'SLOT_NOT_WATCHABLE' ? 'Bu saat artık takip edilemiyor. Saatleri yenile ve tekrar kontrol et.'
          : 'Takip güncellenemedi. Yeniden dene.')
      } else await refresh()
    } catch {
      setFailure('Takip güncellenemedi. Yeniden dene.')
    } finally {
      running.current = false
      setPending(undefined)
    }
  }

  const markRead = useCallback(async (id: string) => {
    if (!client || !member) return
    const { error } = await client.rpc('pilot_read_slot_alert', { slot_id: id })
    if (!error) await refresh()
  }, [client, member, refresh])

  return { items, failure, pending, refresh, change, markRead,
    unread: items.filter(item => item.opened_at && !item.seen_at).length }
}
