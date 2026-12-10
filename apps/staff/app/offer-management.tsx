'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { dateTime, money, offerCategories, parseMoney, type OfferAdminData, type SupabaseClient } from '@zemin/pilot'

import { OfferReport } from './offer-report'

type Operation = 'business' | 'campaign' | 'placement' | 'cancel_placement'

function localDate(value?: string) {
  return value ? new Date(Date.parse(value) + 3 * 60 * 60 * 1000).toISOString().slice(0, 16) : undefined
}

const messages: Record<string, string> = {
  INVALID_PLACEMENT_WINDOW: 'Sponsorluk tarihleri kampanyanın yayın aralığında olmalı ve bitiş tarihi gelecekte olmalı.',
  '23505': 'Bu ödeme referansı daha önce kaydedilmiş.',
  CAMPAIGN_BUSINESS_LOCKED: 'Etkileşim veya sponsorluk kaydı olan kampanyanın işletmesi değiştirilemez.',
  FORBIDDEN: 'Fırsatları yönetme yetkiniz bulunmuyor.',
}

export function OfferManagement({ client }: { client: SupabaseClient }) {
  const [data, setData] = useState<OfferAdminData>()
  const [businessId, setBusinessId] = useState('')
  const [campaignId, setCampaignId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reportBusinessId, setReportBusinessId] = useState('')
  const [placementVersion, setPlacementVersion] = useState(0)
  const [stopping, setStopping] = useState<string | null>(null)
  const stopDialog = useRef<HTMLDialogElement>(null)

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const request = client.rpc('campus_offers_admin')
    if (signal) request.abortSignal(signal)
    const result = await request
    if (signal?.aborted) return
    if (result.error) {
      if (result.error.message === 'FORBIDDEN') setData(undefined)
      else setError('Fırsat yönetimi verileri yüklenemedi.')
      return
    }
    setError('')
    setData(result.data as OfferAdminData)
  }, [client])

  useEffect(() => {
    if (stopping && !stopDialog.current?.open) stopDialog.current?.showModal()
  }, [stopping])

  useEffect(() => {
    const abort = new AbortController()
    void refresh(abort.signal)
    return () => abort.abort()
  }, [refresh])

  if (!data) return error ? <div>
    <p role="alert" className="error">{error}</p>
    <button type="button" className="secondary" onClick={() => void refresh()}>Yeniden dene</button>
  </div> : null
  const business = data.businesses.find(item => item.id === businessId)
  const campaign = data.campaigns.find(item => item.id === campaignId)

  async function save(operation: Operation, payload: Record<string, unknown>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { data: id, error } = await client.rpc('campus_offer_action', { operation, payload })
      if (error) {
        setError(messages[error.message] ?? messages[error.code] ?? 'Kayıt tamamlanamadı. Alanları kontrol edin.')
        return
      }
      await refresh()
      if (operation === 'business') setBusinessId(id as string)
      if (operation === 'campaign') setCampaignId(id as string)
      if (operation === 'placement') setPlacementVersion(version => version + 1)
      setNotice(operation === 'cancel_placement' ? 'Sponsorlu görünürlük durduruldu.' : 'Değişiklikler kaydedildi.')
    } catch {
      setError('Bağlantı kurulamadı. Yeniden deneyin.')
    } finally {
      setBusy(false)
    }
  }

  async function setVerification(id: string, enabled: boolean) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { error } = await client.rpc('campus_offer_verification', { offer_id: id, enabled })
      if (error) throw error
      await refresh()
      setNotice(enabled ? 'Kasada tek kullanımlık kod doğrulaması açıldı.' : 'Kasada kod doğrulaması kapatıldı.')
    } catch {
      setError('Kod doğrulama ayarı kaydedilemedi.')
    } finally {
      setBusy(false)
    }
  }

  function submit(operation: Exclude<Operation, 'cancel_placement'>, event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const payload: Record<string, unknown> = Object.fromEntries(fields)
    if (operation === 'business') {
      payload.id = businessId
      payload.active = fields.has('active')
    } else {
      payload.starts_at = `${fields.get('starts_at')}+03:00`
      payload.ends_at = `${fields.get('ends_at')}+03:00`
      if (fields.get('starts_at')! >= fields.get('ends_at')!) {
        setError('Bitiş tarihi başlangıçtan sonra olmalı.')
        return
      }
      if (operation === 'campaign') {
        payload.id = campaignId
        payload.published = fields.has('published')
      } else {
        const amount = parseMoney(String(fields.get('amount')))
        if (!amount || amount > 100000000) {
          setError('Geçerli bir ödeme tutarı girin.')
          return
        }
        payload.amount = amount
      }
    }
    void save(operation, payload)
  }

  return <section aria-labelledby="offers-admin-title" className="offerAdmin">
    <h2 id="offers-admin-title">Fırsat yönetimi</h2>
    <p className="muted">Anlaşmalı işletmeleri, öğrenci kampanyalarını ve sponsorlu görünürlüğü yönetin.</p>
    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status" className="notice">{notice}</p>}
    <div className="offerForms">
      <div className="card">
        <h3>İşletmeler</h3>
        <label>Düzenlenecek işletme<select value={businessId} disabled={busy} onChange={event => setBusinessId(event.target.value)}>
          <option value="">Yeni işletme</option>
          {data.businesses.map(item => <option value={item.id} key={item.id}>{item.name}{item.active ? '' : ' (gizli)'}</option>)}
        </select></label>
        <form key={businessId} onSubmit={event => submit('business', event)}>
          <label>İşletme adı<input name="name" required maxLength={100} defaultValue={business?.name} /></label>
          <label>Kategori<select name="category" defaultValue={business?.category}>
            {Object.entries(offerCategories).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select></label>
          <label>Adres<input name="address" required maxLength={240} defaultValue={business?.address} /></label>
          <div className="offerFields">
            <label>Enlem<input name="latitude" type="number" step="any" min="36.770" max="36.802" required defaultValue={business?.latitude} /></label>
            <label>Boylam<input name="longitude" type="number" step="any" min="34.506" max="34.552" required defaultValue={business?.longitude} /></label>
          </div>
          <label className="offerCheck"><input name="active" type="checkbox" defaultChecked={business?.active ?? false} />İşletmeyi listede ve haritada göster</label>
          <button disabled={busy}>İşletmeyi kaydet</button>
        </form>
      </div>
      <div className="card">
        <h3>Kampanyalar</h3>
        <label>Düzenlenecek kampanya<select value={campaignId} disabled={busy} onChange={event => setCampaignId(event.target.value)}>
          <option value="">Yeni kampanya</option>
          {data.campaigns.map(item => <option value={item.id} key={item.id}>{item.title}{item.published ? '' : ' (taslak)'}</option>)}
        </select></label>
        <form key={campaignId} onSubmit={event => submit('campaign', event)}>
          <label>İşletme<select name="business" required defaultValue={campaign?.business ?? ''}>
            <option value="">İşletme seçin</option>
            {data.businesses.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select></label>
          <label>Teklif başlığı<input name="title" required maxLength={120} defaultValue={campaign?.title} /></label>
          <label>Açıklama<textarea name="description" required maxLength={400} defaultValue={campaign?.description} /></label>
          <label>Kullanım koşulları<textarea name="terms" required maxLength={800} defaultValue={campaign?.terms} /></label>
          <label>Kampanya kodu (isteğe bağlı)<input name="code" maxLength={40} defaultValue={campaign?.code ?? ''} /></label>
          <Dates start={campaign?.starts_at} end={campaign?.ends_at} />
          <label className="offerCheck"><input name="published" type="checkbox" defaultChecked={campaign?.published ?? false} />Yayın aralığında göster</label>
          <button disabled={busy || !data.businesses.length}>Kampanyayı kaydet</button>
        </form>
        {campaign && <div className="offerVerification">
          <p className="muted">{campaign.verified_redemption ? 'Bu kampanya kasada onaylanan tek kullanımlık kod kullanıyor.'
            : 'Tek kullanımlık kod için işletmenin yetkili kasiyer hesabı olmalı.'}</p>
          <button type="button" className="secondary" disabled={busy} onClick={() => void setVerification(campaign.id, !campaign.verified_redemption)}>
            {campaign.verified_redemption ? 'Kasada doğrulamayı kapat' : 'Kasada doğrulamayı aç'}
          </button>
        </div>}
      </div>
      <div className="card">
        <h3>Sponsorluk</h3>
        <p className="muted">Tahsil edilen ödemeyi referansıyla kaydedin. Sponsorlu görünürlük seçilen tarih aralığında başlar.</p>
        <form key={placementVersion} onSubmit={event => submit('placement', event)}>
          <label>Sponsorlu kampanya<select name="campaign" required defaultValue="">
            <option value="">Kampanya seçin</option>
            {data.campaigns.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}
          </select></label>
          <label>Tahsil edilen tutar (TL)<input name="amount" inputMode="decimal" required /></label>
          <label>Ödeme referansı<input name="payment_reference" maxLength={120} required /></label>
          <Dates />
          <button disabled={busy || !data.campaigns.length}>Sponsorluğu kaydet</button>
        </form>
      </div>
    </div>
    {data.businesses.length > 0 && <div className="card reportToggle">
      <label>Raporlanacak işletme<select value={reportBusinessId} onChange={event => setReportBusinessId(event.target.value)}>
        <option value="">İşletme seçin</option>
        {data.businesses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      {reportBusinessId && <OfferReport key={reportBusinessId} client={client} businessId={reportBusinessId} />}
    </div>}
    {data.placements.length > 0 && <div className="card tableWrap"><table>
      <caption>Sponsorluk kayıtları</caption>
      <thead><tr><th scope="col">Kampanya</th><th scope="col">Yayın aralığı</th><th scope="col">Ödeme</th><th scope="col">Durum</th></tr></thead>
      <tbody>{data.placements.map(item => <tr key={item.id}>
        <th scope="row">{data.campaigns.find(campaign => campaign.id === item.campaign)?.title}</th>
        <td>{dateTime(item.starts_at)} – {dateTime(item.ends_at)}</td>
        <td>{money(item.amount)} · {item.payment_reference}</td>
        <td>{item.cancelled_at ? 'Durduruldu' : Date.parse(item.ends_at) <= Date.now() ? 'Süresi doldu' :
          <button type="button" className="secondary" disabled={busy}
            onClick={() => setStopping(item.id)}>Sponsorluğu durdur</button>}</td>
      </tr>)}</tbody>
    </table></div>}
    <dialog ref={stopDialog} aria-labelledby="stop-dialog-title" onClose={() => setStopping(null)}
      onCancel={event => { if (busy) event.preventDefault() }}>
      {stopping && <div className="dialogBody">
        <h2 id="stop-dialog-title">Sponsorluğu durdur</h2>
        <p>Kampanya sponsorlu görünürlüğünü hemen kaybeder. Bu işlem geri alınamaz; yeniden sponsorluk için yeni bir ödeme kaydı girmeniz gerekir.</p>
        <div className="dialogActions">
          <button className="secondary" type="button" autoFocus disabled={busy} onClick={() => stopDialog.current?.close()}>Vazgeç</button>
          <button type="button" className="dangerButton" disabled={busy} onClick={() => {
            const id = stopping
            void save('cancel_placement', { id }).then(() => stopDialog.current?.close())
          }}>Sponsorluğu durdur</button>
        </div>
      </div>}
    </dialog>
  </section>
}

function Dates({ start, end }: { start?: string; end?: string }) {
  return <div className="offerFields offerDates">
    <label>Başlangıç (İstanbul)<input name="starts_at" type="datetime-local" required defaultValue={localDate(start)} /></label>
    <label>Bitiş (İstanbul)<input name="ends_at" type="datetime-local" required defaultValue={localDate(end)} /></label>
  </div>
}
