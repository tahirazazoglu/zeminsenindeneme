'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { dateTime, type CashierBusiness, type OfferReceipt, type SupabaseClient } from '@zemin/pilot'

import { OfferReport } from './offer-report'

const messages: Record<string, string> = {
  INVALID_CODE: 'Kod bulunamadı. İşletmeyi ve kodu kontrol edin.',
  CODE_USED: 'Bu kod daha önce kullanılmış.',
  CODE_EXPIRED: 'Kodun veya kampanyanın süresi dolmuş. Öğrenci uygulamadan durumu kontrol edebilir.',
  FORBIDDEN: 'Bu işletmede kod onaylama yetkiniz yok.',
}

export function OfferCheckout({ client, unassigned }: { client: SupabaseClient; unassigned: boolean }) {
  const [businesses, setBusinesses] = useState<CashierBusiness[]>()
  const [business, setBusiness] = useState('')
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<OfferReceipt>()
  const [error, setError] = useState('')
  const [showReport, setShowReport] = useState(false)

  useEffect(() => {
    const abort = new AbortController()
    void client.rpc('campus_cashier_businesses').abortSignal(abort.signal).then(({ data, error }) => {
      if (abort.signal.aborted) return
      if (error) setError('Kasa yetkileri yüklenemedi. Sayfayı yenileyin.')
      else {
        const assigned = data as CashierBusiness[]
        setBusinesses(assigned)
        setBusiness(assigned[0]?.id ?? '')
      }
    })
    return () => abort.abort()
  }, [client])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !business) return
    const form = event.currentTarget
    const code = String(new FormData(form).get('code')).replace(/[\s-]+/g, '').toUpperCase()
    setError('')
    setReceipt(undefined)
    if (!/^[0-9A-F]{12}$/.test(code)) {
      setError('Öğrencinin gösterdiği 12 karakterli kodu girin.')
      return
    }
    setBusy(true)
    try {
      const { data, error } = await client.rpc('campus_offer_redeem', { business_id: business, offer_code: code })
      if (error) {
        setError(messages[error.message] ?? 'Sonuç alınamadı. Aynı kodla tekrar deneyin.')
        return
      }
      setReceipt(data as OfferReceipt)
      form.reset()
    } catch {
      setError('Bağlantı kurulamadı. Aynı kodla tekrar deneyin.')
    } finally {
      setBusy(false)
    }
  }

  if (!businesses?.length) return error ? <p role="alert" className="error">{error}</p>
    : unassigned && businesses ? <section className="card"><h2>Tesis veya işletme atanmamış</h2></section> : null

  return <section className="card offerCheckout" aria-labelledby="offer-checkout-heading">
    <h2 id="offer-checkout-heading">Kasada fırsat onayla</h2>
    <form onSubmit={submit} onInput={() => { setReceipt(undefined); setError('') }}>
      {businesses.length === 1 ? <p className="muted">{businesses[0].name}</p> :
        <label>İşletme<select value={business} disabled={busy} onChange={event => setBusiness(event.target.value)}>
          {businesses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
      <label>Öğrencinin fırsat kodu<input name="code" maxLength={24} required readOnly={busy}
        autoComplete="off" autoCapitalize="characters" spellCheck={false} /></label>
      <button disabled={busy}>{busy ? 'Onaylanıyor…' : 'Kullanımı onayla'}</button>
    </form>
    {error && <p role="alert" className="error">{error}</p>}
    {receipt && <p role="status" className="notice">Kullanım onaylandı · {receipt.title} · {dateTime(receipt.redeemed_at)}</p>}
    <button type="button" className="secondary reportToggle" aria-expanded={showReport}
      onClick={() => setShowReport(previous => !previous)}>{showReport ? 'Raporu kapat' : 'Kampanya raporunu aç'}</button>
    {showReport && business && <OfferReport key={business} client={client} businessId={business} />}

  </section>
}
