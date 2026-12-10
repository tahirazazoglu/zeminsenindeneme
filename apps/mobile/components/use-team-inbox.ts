import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import type { SupabaseClient, TeamInboxItem } from '@zemin/pilot'

const empty: TeamInboxItem[] = []

export function useTeamInbox(client: SupabaseClient | null, member: string | null, enabled: boolean) {
  const [snapshot, setSnapshot] = useState<{ member: string; items: TeamInboxItem[] }>()
  const [failedMember, setFailedMember] = useState<string>()
  const generation = useRef(0)
  const ready = !!member && snapshot?.member === member
  const items = ready ? snapshot.items : empty

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!client || !member) return
    const request = ++generation.current
    const query = client.rpc('pilot_team_inbox')
    if (signal) query.abortSignal(signal)
    const { data, error } = await query
    if (signal?.aborted || request !== generation.current) return
    if (error || !Array.isArray(data)) setFailedMember(member)
    else {
      setSnapshot(current => current?.member === member && JSON.stringify(current.items) === JSON.stringify(data)
        ? current : { member, items: data as TeamInboxItem[] })
      setFailedMember(undefined)
    }
  }, [client, member])

  useEffect(() => {
    if (!member || !client) return
    const abort = new AbortController()
    const active = () => { if (AppState.currentState !== 'background') void refresh(abort.signal) }
    active()
    const timer = setInterval(active, enabled ? 15_000 : 60_000)
    const listener = AppState.addEventListener('change', value => { if (value === 'active') active() })
    return () => { abort.abort(); listener.remove(); clearInterval(timer); generation.current += 1 }
  }, [client, member, enabled, refresh])

  return { items, ready, error: !!member && failedMember === member, refresh,
    unread: items.reduce((total, item) => total + item.unread, 0) }
}
