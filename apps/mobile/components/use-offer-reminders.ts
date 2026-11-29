import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import type { CampusOffer } from '@zemin/pilot'
import { refreshReminders, reminderIsCalendar, setOfferReminder } from './offer-reminders'

export function reminderTime(endsAt: string, now = Date.now()) {
  const deadline = Date.parse(endsAt)
  return [24 * 60, 60, 10].map(minutes => deadline - minutes * 60000).find(time => time > now + 60000)
}

export function useOfferReminders(
  member: string | null | undefined,
  saved: string[] | undefined,
  offers: CampusOffer[] | undefined,
) {
  const [state, setState] = useState<{ member: string; ids: string[] }>()
  const ids = state && state.member === member ? state.ids : []

  useEffect(() => {
    if (reminderIsCalendar || member === undefined) return
    let active = true
    const valid = saved && offers ? new Map(offers.filter(offer => saved.includes(offer.id)).map(offer => [offer.id, offer.ends_at])) : undefined
    const refresh = () => {
      void refreshReminders(member, valid).then(current => {
        if (active && member) setState({ member, ids: current })
      }).catch(() => {})
    }
    refresh()
    const subscription = AppState.addEventListener('change', status => { if (status === 'active') refresh() })
    return () => { active = false; subscription.remove() }
  }, [member, saved, offers])

  async function change(offer: CampusOffer, at: number | null) {
    if (!member) return
    await setOfferReminder(offer, member, at)
    if (reminderIsCalendar) return
    setState(previous => ({ member, ids: at === null
      ? (previous?.member === member ? previous.ids : []).filter(id => id !== offer.id)
      : [...new Set([...(previous?.member === member ? previous.ids : []), offer.id])] }))
  }

  return { ids, change }
}
