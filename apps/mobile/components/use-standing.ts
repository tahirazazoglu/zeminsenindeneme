import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@zemin/pilot'

export type Standing = {
  suspended_until: string | null
  recent_no_shows: number
  attendance: { reservation: string; status: 'attended' | 'no_show' }[]
}

// Attendance staff marked and whether new bookings are paused. Reloaded whenever the pilot data
// changes, so a fresh mark or a correction shows up with the next refresh. Errors stay silent:
// the server still refuses a paused booking with its own message.
export function useStanding(client: SupabaseClient | null, member: string | null, revision: unknown) {
  const [standing, setStanding] = useState<{ member: string; value: Standing }>()

  useEffect(() => {
    if (!client || !member) return
    const abort = new AbortController()
    void client.rpc('pilot_my_standing').abortSignal(abort.signal).then(({ data, error }) => {
      if (abort.signal.aborted || error || !data) return
      setStanding(current => current?.member === member && JSON.stringify(current.value) === JSON.stringify(data)
        ? current : { member, value: data as Standing })
    })
    return () => abort.abort()
  }, [client, member, revision])

  return standing?.member === member ? standing.value : null
}
