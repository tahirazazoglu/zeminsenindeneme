import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { timeLabel, type OfferCode, type SupabaseClient } from '@zemin/pilot'
import { Button } from './student-controls'
import { color } from './theme'

type Props = {
  client: SupabaseClient | null
  offerId: string
  member: string | null | undefined
  signIn: () => void
}

export function OfferCodeControl({ client, offerId, member, signIn }: Props) {
  const [result, setResult] = useState<OfferCode>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)

  useEffect(() => {
    if (!result?.code || expired) return
    const timer = setTimeout(() => setExpired(true), Math.max(0, Date.parse(result.expires_at) - Date.now()))
    return () => clearTimeout(timer)
  }, [result, expired])

  async function getCode() {
    if (!client || busy) return
    setBusy(true)
    setError('')
    try {
      const { data, error } = await client.rpc('campus_offer_code', { offer_id: offerId })
      if (error) {
        setError(error.message === 'OFFER_UNAVAILABLE' ? 'Bu fırsatın kodu artık alınamıyor.'
          : 'Kod bilgisi alınamadı. Tekrar dene.')
        return
      }
      setResult(data as OfferCode)
      setExpired(false)
    } catch {
      setError('Bağlantı kurulamadı. Tekrar dene.')
    } finally {
      setBusy(false)
    }
  }

  if (!client) return null
  return <View style={styles.box}>
    {result?.redeemed_at ? <Text accessibilityLiveRegion="polite" style={styles.copy}>Kullanıldı.</Text> : <>
      {result?.code && !expired ? <View accessibilityLiveRegion="polite">
        <Text style={styles.copy}>Kasada göster · Geçerlilik: {timeLabel(result.expires_at)}</Text>
        <Text selectable style={styles.code}>{result.code.match(/.{4}/g)?.join(' ')}</Text>
      </View> : <Text style={styles.copy}>{expired ? 'Kodun süresi doldu.'
        : 'Öğrenci başına bir kullanım.'}</Text>}
      {error && <Text accessibilityRole="alert" style={styles.copy}>{error}</Text>}
      <View style={styles.action}>
        {member ? <Button label={busy ? 'Kontrol ediliyor…' : result?.code && !expired ? 'Kullanım durumunu kontrol et'
          : expired ? 'Yeni kod al' : 'Tek kullanımlık kod al'} onPress={() => void getCode()} disabled={busy} />
          : <Button label="Kod almak için giriş yap" onPress={signIn} disabled={member === undefined} />}
      </View>
    </>}
  </View>
}

const styles = StyleSheet.create({
  box: { borderRadius: 8, backgroundColor: color.tint, padding: 12, gap: 8 },
  copy: { color: color.ink, fontSize: 14, lineHeight: 20 },
  code: { color: color.forest, fontSize: 23, fontWeight: '800', letterSpacing: 1, marginTop: 3 },
  action: { alignItems: 'flex-start' },
})
