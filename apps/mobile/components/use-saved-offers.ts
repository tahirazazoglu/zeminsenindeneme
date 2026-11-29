import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import type { SupabaseClient } from '@zemin/pilot'

type SavedState = { member: string; ids: string[] }
const noIds: string[] = []

export function useSavedOffers(client: SupabaseClient | null, member: string | null | undefined) {
  const [state, setState] = useState<SavedState>()
  const [failedMember, setFailedMember] = useState<string>()
  const [pending, setPending] = useState<{ member: string; id: string }>()
  const mutation = useRef<typeof pending>(undefined)
  const version = useRef(0)
  const ids = state && state.member === member ? state.ids : noIds
  const ready = !!member && state?.member === member

  const reload = useCallback(async (signal?: AbortSignal) => {
    if (!client || !member || mutation.current?.member === member) return
    const request = ++version.current
    const query = client.rpc('campus_saved_offers')
    if (signal) query.abortSignal(signal)
    const { data, error } = await query
    if (signal?.aborted || request !== version.current) return
    if (error || !Array.isArray(data)) setFailedMember(member)
    else {
      setState({ member, ids: data as string[] })
      setFailedMember(undefined)
    }
  }, [client, member])

  useEffect(() => {
    const abort = new AbortController()
    void reload(abort.signal)
    const subscription = AppState.addEventListener('change', status => {
      if (status === 'active') void reload(abort.signal)
    })
    return () => { abort.abort(); subscription.remove(); version.current += 1 }
  }, [reload])

  async function change(id: string, saved: boolean) {
    if (!client || !member || !ready || mutation.current) return false
    const event = { member, id }
    mutation.current = event
    setPending(event)
    const request = ++version.current
    try {
      const { data, error } = await client.rpc('campus_set_offer_saved', { offer_id: id, saved })
      if (error || data !== saved || request !== version.current) return false
      setState(previous => previous?.member !== member ? previous : { member, ids: saved
        ? [...new Set([...previous.ids, id])] : previous.ids.filter(value => value !== id) })
      return true
    } catch {
      return false
    } finally {
      mutation.current = undefined
      setPending(undefined)
    }
  }

  return { ids, ready, error: !!member && failedMember === member, pending: pending?.member === member ? pending?.id : undefined, change, reload }
}
