import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@zemin/pilot'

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

  useEffect(() => {
    void reload().catch(() => {})
    return () => activeRequest.current?.abort()
  }, [reload])

  return { links, reload }
}
