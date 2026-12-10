import { useEffect, useState } from 'react'
import type { usePilot } from '@zemin/pilot/react'
import type { client as studentClient } from './mobile-supabase'
import { listenForSlotAlert } from './slot-push'

type Pilot = ReturnType<typeof usePilot>

// A tapped slot notification opens its slot once the server confirms the alert belongs to the signed-in student.
export function usePushedSlotAlert({ client, member, role, openSlotAlert }: {
  client: typeof studentClient
  member: Pilot['member']
  role: string | undefined
  openSlotAlert: (slotId: string) => Promise<void>
}) {
  const [pushSlot, setPushSlot] = useState<string>()

  useEffect(() => listenForSlotAlert(setPushSlot), [])

  useEffect(() => {
    if (!pushSlot || !client || !member || role !== 'student') return
    const abort = new AbortController()
    void client.rpc('pilot_slot_alerts').abortSignal(abort.signal).then(({ data, error }) => {
      if (abort.signal.aborted || error) return
      setPushSlot(undefined)
      if (Array.isArray(data) && data.some(alert => alert.slot_id === pushSlot && alert.opened_at)) void openSlotAlert(pushSlot)
    })
    return () => abort.abort()
  }, [pushSlot, member, role, openSlotAlert])
}
