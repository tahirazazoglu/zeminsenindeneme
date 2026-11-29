'use client'

import { useCallback, useEffect, useState } from 'react'
import { dayLabel, type OfferReportRow, type SupabaseClient } from '@zemin/pilot'

export function OfferReport({ client, businessId }: { client: SupabaseClient; businessId: string }) {
  const [rows, setRows] = useState<OfferReportRow[]>()
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const reload = useCallback(() => { setLoading(true); setError(false); setAttempt(previous => previous + 1) }, [])

  useEffect(() => {
    const abort = new AbortController()
    void client.rpc('campus_offer_report', { business_id: businessId }).abortSignal(abort.signal).then(({ data, error }) => {
      if (abort.signal.aborted) return
      setLoading(false)
      if (error) setError(true)
      else setRows(data as OfferReportRow[])
    })
    return () => abort.abort()
  }, [client, businessId, attempt])

  return <section className="offerReport" aria-label="Kampanya raporu">
    <div className="sectionTop">
      <h3>Kampanya raporu</h3>
      <button type="button" className="secondary" disabled={loading} onClick={reload}>Raporu yenile</button>
    </div>
    <p className="muted">Açma, haritaya geçme ve kaydetme sayıları tekil öğrencileri kapsar. Kaydedip daha sonra kaldıran öğrenciler de sayılır.</p>
    {loading && <p role="status" className="muted">Rapor yükleniyor…</p>}
    {error && <p role="alert" className="error">Rapor yüklenemedi. Yeniden deneyin.</p>}
    {!loading && !error && !rows?.length && <p className="muted">Bu işletmede henüz kampanya yok.</p>}
    {!!rows?.length && <div className="tableWrap"><table>
      <thead><tr><th scope="col">Kampanya</th><th scope="col">Açan</th><th scope="col">Haritaya geçen</th><th scope="col">Kaydeden</th><th scope="col">Kasada kullanan</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <th scope="row">{row.title}<small className="muted">{dayLabel(row.starts_at)} – {dayLabel(row.ends_at)}</small></th>
        <td>{row.views}</td>
        <td>{row.map_visits}</td>
        <td>{row.saves}</td>
        <td>{row.verified_redemption || row.redemptions > 0 ? row.redemptions : 'Doğrulama kapalı'}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>
}
