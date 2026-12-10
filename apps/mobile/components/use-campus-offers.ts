import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import type { CampusOffer, CampusPartner, SupabaseClient } from '@zemin/pilot'

export function useCampusOffers(client: SupabaseClient | null) {
  const [offers, setOffers] = useState<CampusOffer[]>([])
  const [partners, setPartners] = useState<CampusPartner[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(client ? 'loading' : 'ready')
  const currentRequest = useRef<AbortController>(undefined)
  const reload = useCallback(async () => {
    if (!client) return
    currentRequest.current?.abort()
    const abort = new AbortController()
    currentRequest.current = abort
    await Promise.all([
      client.rpc('campus_offers').abortSignal(abort.signal),
      client.rpc('campus_partners').abortSignal(abort.signal),
    ]).then(([offers, partners]) => {
      if (abort.signal.aborted) return
      if (offers.error || partners.error || !Array.isArray(offers.data) || !Array.isArray(partners.data)) {
        setStatus('error')
        return
      }
      setOffers(current => JSON.stringify(current) === JSON.stringify(offers.data) ? current : offers.data)
      setPartners(current => JSON.stringify(current) === JSON.stringify(partners.data) ? current : partners.data)
      setStatus('ready')
    }).catch(() => { if (!abort.signal.aborted) setStatus('error') })
  }, [client])

  useEffect(() => {
    if (!client) return
    void reload()
    const interval = setInterval(() => void reload(), 60_000)
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void reload() })
    return () => { currentRequest.current?.abort(); clearInterval(interval); subscription.remove() }
  }, [client, reload])

  const live = useMemo(() => offers.filter(offer => Date.parse(offer.ends_at) > Date.now()), [offers])
  return { status, reload, partners, offers: live }
}
