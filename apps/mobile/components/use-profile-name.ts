import { useCallback, useEffect, useState } from 'react'
import type { StudentDetails } from '@zemin/pilot'
import type { usePilot } from '@zemin/pilot/react'
import type { client as studentClient } from './mobile-supabase'

type Pilot = ReturnType<typeof usePilot>

// A saved name shows immediately and gives way to the dashboard once a refresh has caught up with it.
export function useProfileName({ client, member, data, refresh }: {
  client: typeof studentClient
  member: Pilot['member']
  data: Pilot['data']
  refresh: Pilot['refresh']
}) {
  const [updatedProfile, setUpdatedProfile] = useState<{ member: string; name: string }>()
  const profileName = updatedProfile && updatedProfile.member === member ? updatedProfile.name : data?.profile.name
  const clearProfileName = useCallback(() => setUpdatedProfile(undefined), [])

  useEffect(() => {
    if (updatedProfile?.member === data?.profile.id && updatedProfile?.name === data?.profile.name) {
      setUpdatedProfile(undefined)
    }
  }, [updatedProfile, data?.profile.id, data?.profile.name])

  async function saveProfile(name: string, details?: StudentDetails): Promise<{ name: string; details?: StudentDetails }> {
    if (!client || !member) throw new Error('Oturum gerekli')
    if (details) {
      const { data: updated, error } = await client.rpc('pilot_save_student_details', { display_name: name, details })
      if (error || typeof updated?.name !== 'string') throw error ?? new Error('Profil kaydedilemedi')
      setUpdatedProfile({ member, name: updated.name })
      void refresh()
      return { name: updated.name, details: { faculty: updated.faculty, department: updated.department,
        study_year: updated.study_year, sports: updated.sports } }
    }

    const { data: updated, error } = await client.rpc('pilot_update_display_name', { display_name: name })
    if (error || typeof updated !== 'string') throw error ?? new Error('Görünen ad kaydedilemedi')
    setUpdatedProfile({ member, name: updated })
    void refresh()
    return { name: updated }
  }

  return { profileName, saveProfile, clearProfileName }
}
