import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@zemin/pilot'

const retryDelays = [2000, 5000, 15000]

export type CampusBookingLink = { facility_id: string; map_key: string }

export function useCampusBookingLinks(client: SupabaseClient | null) {
  const [links, setLinks] = useState<CampusBookingLink[]>([])
  const activeRequest = useRef<AbortController>(undefined)

  const reload = useCallback(async () => {
    if (!client) return
    activeRequest.current?.abort()
    const request = new AbortController()
    activeRequest.current = request
    const { data, error } = await client.rpc('pilot_campus_bookable').abortSignal(request.signal)
    if (request.signal.aborted) return
    if (error) throw error
    if (Array.isArray(data)) setLinks(data)
  }, [client])

  // Booking shortcuts on the map and in the directory depend on this list, so a failed load
  // is retried with backoff instead of silently hiding them until the next manual refresh.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let cancelled = false
    const attempt = (index: number) => {
      void reload().catch(() => {
        if (cancelled || index >= retryDelays.length) return
        timer = setTimeout(() => attempt(index + 1), retryDelays[index])
      })
    }
    attempt(0)
    return () => {
      cancelled = true
      clearTimeout(timer)
      activeRequest.current?.abort()
    }
  }, [reload])

  return { links, reload }
}
