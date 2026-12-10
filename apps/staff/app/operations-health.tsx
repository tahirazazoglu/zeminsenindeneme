'use client'

import { useCallback, useEffect, useState } from 'react'
import { timeLabel, type SupabaseClient } from '@zemin/pilot'

type Health = {
  checked_at: string
  overdue_listings: number
  stale_pushes: number
  ledger_drift: number
  settlement: { status: string; at: string | null } | null
}

const settlementLagMinutes = 5

// Only offer operators may read operations health; for everyone else the panel stays silent.
export function OperationsHealth({ client }: { client: SupabaseClient }) {
  const [health, setHealth] = useState<Health | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    let request = client.rpc('pilot_operations_health')
    if (signal) request = request.abortSignal(signal)
    const { data, error } = await request
    if (signal?.aborted) return
    if (error) {
      if (error.message === 'FORBIDDEN') setHealth(null)
      else setFailed(true)
      return
    }
    setFailed(false)
    setHealth(data as Health)
  }, [client])

  useEffect(() => {
    const abort = new AbortController()
    void load(abort.signal)
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load() }, 60000)
    return () => { abort.abort(); clearInterval(timer) }
  }, [load])

  if (failed) return <p className="muted healthLine">Sistem durumu alınamadı. <button type="button" className="linkButton" onClick={() => void load()}>Yeniden dene</button></p>
  if (!health) return null

  const problems: string[] = []
  const settledAt = health.settlement?.at ? Date.parse(health.settlement.at) : null
  if (!health.settlement) problems.push('Zamanlanmış mutabakat görevinin kaydı bulunamadı. Kabul edilen ödemeler ve blokeler maç başlangıcında işlenmeyebilir.')
  else if (health.settlement.status !== 'succeeded') problems.push(`Son mutabakat çalışması başarısız oldu (${health.settlement.status}).`)
  else if (settledAt && Date.parse(health.checked_at) - settledAt > settlementLagMinutes * 60000) {
    problems.push(`Mutabakat en son ${timeLabel(health.settlement.at!)} saatinde çalıştı; zamanlanmış görev durmuş olabilir.`)
  }
  if (health.overdue_listings > 0) problems.push(`${health.overdue_listings} ilan başlangıç saatini geçtiği halde kapanmadı; oyuncu blokeleri bekliyor.`)
  if (health.stale_pushes > 0) problems.push(`${health.stale_pushes} boş saat bildirimi 10 dakikadan uzun süredir gönderilemedi. slot-alerts görevini kontrol edin.`)
  if (health.ledger_drift > 0) problems.push(`${health.ledger_drift} kayıtta cüzdan defteri tutarsız. Para hareketlerini inceleyin.`)

  if (problems.length === 0) return <p className="muted healthLine" role="status">
    Sistem durumu: mutabakat ve bildirimler çalışıyor, cüzdan defteri tutarlı · {timeLabel(health.checked_at)}
  </p>
  return <section className="card healthAlert" role="alert" aria-labelledby="health-title">
    <h2 id="health-title">Operasyon uyarısı</h2>
    <ul>{problems.map(problem => <li key={problem}>{problem}</li>)}</ul>
    <button type="button" className="secondary" onClick={() => void load()}>Durumu yenile</button>
  </section>
}
