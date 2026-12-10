import { Link } from 'expo-router'
import Feather from '@expo/vector-icons/Feather'
import { useState, type ComponentProps } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { dateTime, offerCategories, type CampusOffer, type CampusPartner, type OfferCategory, type SupabaseClient } from '@zemin/pilot'
import { reminderIsCalendar } from './offer-reminders'
import { reminderTime, type useOfferReminders } from './use-offer-reminders'
import type { useSavedOffers } from './use-saved-offers'
import { OfferCodeControl } from './offer-code'
import { Button, Disclosure, EmptyState, IconButton, SectionTabs } from './student-controls'
import { color } from './theme'

const icons = { food: 'coffee', study: 'book-open', sports: 'activity', other: 'shopping-bag' } satisfies Record<OfferCategory, ComponentProps<typeof Feather>['name']>
const sections = ['Kampanyalar', 'Kaydettiklerim', 'İşletmeler'] as const
const sectionTitles = { Kaydettiklerim: 'Kayıtlı' }
type Section = typeof sections[number]

type Props = {
  client: SupabaseClient | null
  member: string | null | undefined
  signIn: (offerId?: string, saved?: boolean) => void
  savedOffers: ReturnType<typeof useSavedOffers>
  reminders: ReturnType<typeof useOfferReminders>
  initiallySaved?: boolean
  onView: (offerId: string) => void
  offers: CampusOffer[]
  partners: CampusPartner[]
  status: 'loading' | 'ready' | 'error'
  selectedId?: string
  reload: () => void
  openMap: (partnerId: string, campaignId?: string) => void
}

const searchable = (value: string) =>
  value.trim().toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i')

export function Offers({ client, member, signIn, onView, offers, partners, status, selectedId, reload, openMap, savedOffers, reminders, initiallySaved }: Props) {
  const [selected, setSelected] = useState(selectedId)
  const [section, setSection] = useState<Section>(() => initiallySaved ? 'Kaydettiklerim'
    : partners.some(partner => partner.id === selectedId) ? 'İşletmeler' : 'Kampanyalar')
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const [reminderPending, setReminderPending] = useState<string>()
  const savedSection = section === 'Kaydettiklerim'
  const savedIds = new Set(savedOffers.ids)
  const [category, setCategory] = useState<OfferCategory | null>(null)
  const [query, setQuery] = useState('')
  const now = Date.now()
  const search = searchable(query)
  const campaignList = savedSection ? offers.filter(offer => savedIds.has(offer.id)) : offers
  const available = section === 'İşletmeler' ? partners : campaignList
  const categories = (Object.keys(offerCategories) as OfferCategory[]).filter(key => available.some(item => item.category === key))
  const activeCategory = category && categories.includes(category) ? category : null
  const includesSearch = (value: string) => searchable(value).includes(search)
  const paid = (offer: CampusOffer) => !!offer.sponsored_until && Date.parse(offer.sponsored_until) > now
  const visible = campaignList.filter(offer => (!activeCategory || offer.category === activeCategory)
    && includesSearch(`${offer.business_name} ${offer.title} ${offer.description} ${offerCategories[offer.category]}`))
    .sort((a, b) => Number(paid(b)) - Number(paid(a)) || Date.parse(a.ends_at) - Date.parse(b.ends_at))
  const directory = partners.filter(partner => (!activeCategory || partner.category === activeCategory)
    && includesSearch(`${partner.name} ${partner.address} ${offerCategories[partner.category]}`))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
  const filtered = !!(activeCategory || search)

  function switchSection(next: Section) {
    setSection(next)
    setNotice(undefined)
    setCategory(null)
    setQuery('')
    setSelected(undefined)
  }

  async function toggleSaved(offer: CampusOffer) {
    if (!member) {
      signIn(offer.id)
      return
    }
    const next = !savedIds.has(offer.id)
    const ok = await savedOffers.change(offer.id, next)
    setNotice(ok ? { text: next ? 'Fırsat kaydedildi.' : 'Fırsat kayıtlardan kaldırıldı.' }
      : { text: 'Kayıt güncellenemedi. Tekrar dene.', error: true })
  }

  async function toggleReminder(offer: CampusOffer, at: number | undefined) {
    if (reminderPending) return
    const removing = !reminderIsCalendar && reminders.ids.includes(offer.id)
    if (!removing && at === undefined) return
    setReminderPending(offer.id)
    setNotice(undefined)
    try {
      await reminders.change(offer, removing ? null : (at ?? null))
      setNotice({ text: removing ? 'Hatırlatma kapatıldı.' : reminderIsCalendar
        ? 'Hatırlatma dosyasını takviminde aç.'
        : 'Bu cihazda hatırlatma kuruldu.' })
    } catch (failure) {
      const denied = failure instanceof Error && failure.message === 'PERMISSION_DENIED'
      setNotice({ text: denied ? 'Hatırlatma için cihaz ayarlarında bildirimlere izin ver.'
        : 'Hatırlatma ayarlanamadı. Tekrar dene.', error: true })
    } finally {
      setReminderPending(undefined)
    }
  }

  if (status === 'loading' && !offers.length && !partners.length) return <Text accessibilityLiveRegion="polite" style={styles.body}>Fırsatlar yükleniyor…</Text>
  if (status === 'error' && !offers.length && !partners.length) return <EmptyState icon="wifi-off" title="Fırsatlar yüklenemedi">
    <Button label="Yeniden dene" onPress={reload} />
  </EmptyState>

  return <View style={styles.stack}>
    <SectionTabs items={sections} selected={section} onSelect={switchSection} label="Fırsat bölümleri" titles={sectionTitles} />
    {notice && <Text accessibilityRole={notice.error ? 'alert' : 'status'} accessibilityLiveRegion="polite"
      style={notice.error ? styles.feedbackError : styles.feedback}>{notice.text}</Text>}
    {savedSection && !member ? <EmptyState icon="bookmark" title="Kaydettiklerin için giriş yap">
      {client && <Button label="Giriş yap" disabled={member === undefined} onPress={() => signIn(undefined, true)} />}
    </EmptyState> : savedSection && !savedOffers.ready ? (
      savedOffers.error ? <EmptyState icon="wifi-off" title="Kaydettiklerin yüklenemedi">
        <Button secondary label="Yeniden dene" onPress={() => void savedOffers.reload()} />
      </EmptyState> : <Text accessibilityRole="status" style={styles.body}>Kaydettiklerin yükleniyor…</Text>
    ) : <>
    <View style={styles.search}>
      <Feather name="search" size={20} color={color.muted} aria-hidden />
      <TextInput accessibilityLabel="Kampanya veya işletme ara" placeholder="Ara"
        placeholderTextColor={color.muted} style={styles.searchInput} value={query} onChangeText={setQuery} autoCapitalize="none"
        autoCorrect={false} returnKeyType="search" />
      {query.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Fırsat aramasını temizle"
        onPress={() => setQuery('')} style={styles.clear}><Feather name="x" size={18} color={color.action} aria-hidden /></Pressable>}
    </View>
    {categories.length > 0 && <View style={styles.filters} accessibilityRole="group" accessibilityLabel="Fırsat kategorileri">
      <Category label="Tümü" active={!activeCategory} choose={() => setCategory(null)} />
      {categories.map(key => <Category key={key} label={offerCategories[key]} active={key === activeCategory} choose={() => setCategory(key)} />)}
    </View>}
    {section !== 'İşletmeler' ? <>
      {!visible.length && <EmptyState icon={filtered ? 'search' : 'tag'}
        title={filtered ? 'Eşleşen kampanya bulunamadı' : savedSection ? 'Aktif kayıtlı fırsatın yok' : 'Şu anda aktif kampanya yok'}>
        {filtered ? <Button secondary label="Filtreleri temizle" onPress={() => { setQuery(''); setCategory(null) }} />
          : savedSection ? <Button secondary label="Kampanyaları keşfet" onPress={() => switchSection('Kampanyalar')} />
            : partners.length > 0 && <Button secondary label="İşletmeleri keşfet" onPress={() => switchSection('İşletmeler')} />}
      </EmptyState>}
      {visible.map(offer => {
        const expanded = offer.id === selected
        const sponsored = paid(offer)
        const saved = savedIds.has(offer.id)
        const remindAt = saved ? reminderTime(offer.ends_at, now) : undefined
        const reminderActive = !reminderIsCalendar && reminders.ids.includes(offer.id)
        return <View key={offer.id} style={styles.row}>
          <View style={styles.campaignRow}>
            <Pressable accessibilityRole="button" aria-expanded={expanded}
              onPress={() => {
                if (!expanded) onView(offer.id)
                setSelected(expanded ? undefined : offer.id)
              }} style={({ pressed }) => [styles.summary, styles.campaignCopy, pressed && styles.pressed]}>
              <CategoryIcon category={offer.category} />
              <View style={styles.copy}>
                <Text style={styles.title}>{offer.title}</Text>
                <Text style={styles.business}>{offer.business_name}{sponsored ? ' · Sponsorlu' : ''}</Text>
                {expanded && <Text style={styles.meta}>Bitiş · {dateTime(offer.ends_at)}</Text>}
              </View>
              <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={color.muted} aria-hidden />
            </Pressable>
            {client && <Pressable accessibilityRole="button" aria-pressed={saved}
              accessibilityLabel={(saved ? 'Kayıtlardan kaldır: ' : 'Fırsatı kaydet: ') + offer.title}
              disabled={member === undefined || (!!member && (!savedOffers.ready || !!savedOffers.pending))}
              onPress={() => void toggleSaved(offer)}
              style={({ pressed }) => [styles.bookmark, pressed && styles.pressed]}>
              <Feather name="bookmark" size={20} color={color.action} fill={saved ? color.action : 'none'} aria-hidden />
            </Pressable>}
          </View>
          {expanded && <View style={styles.details}>
            <Text style={styles.body}>{offer.description}</Text>
            <OfferLocation place={offer} openMap={() => openMap(offer.business_id, offer.id)} />
            <Disclosure label="Koşullar" icon="info"><Text style={styles.terms}>{offer.terms}</Text></Disclosure>
            {offer.verified_redemption && <OfferCodeControl key={member ?? 'guest'} client={client} offerId={offer.id} member={member} signIn={() => signIn(offer.id, savedSection)} />}
            {!!offer.code && <View style={styles.codeBox}>
              <Text style={styles.meta}>Kampanya kodu</Text>
              <Text selectable style={styles.code}>{offer.code}</Text>
            </View>}
            {saved && (remindAt !== undefined || reminderActive) && <View style={styles.reminder}>
              <Pressable accessibilityRole="button" disabled={!!reminderPending} style={styles.directions}
                onPress={() => void toggleReminder(offer, remindAt)}>
                <Feather name={reminderActive ? 'bell-off' : reminderIsCalendar ? 'calendar' : 'bell'} size={17} color={color.action} aria-hidden />
                <Text style={styles.linkText}>{reminderActive ? 'Hatırlatmayı kapat'
                  : reminderIsCalendar ? 'Takvim hatırlatması indir' : 'Bu cihazda hatırlat'}</Text>
              </Pressable>
              {remindAt !== undefined && <Text style={styles.meta}>{dateTime(new Date(remindAt).toISOString())}</Text>}
            </View>}
          </View>}
        </View>
      })}
    </> : <>
      {!directory.length && <EmptyState icon="search" title={filtered ? 'Eşleşen işletme bulunamadı' : 'Henüz anlaşmalı işletme yok'}>
        {filtered && <Button secondary label="Filtreleri temizle" onPress={() => { setQuery(''); setCategory(null) }} />}
      </EmptyState>}
      {directory.map(partner => {
        const expanded = partner.id === selected
        const campaignCount = offers.filter(offer => offer.business_id === partner.id).length
        return <View key={partner.id} style={styles.row}>
          <Pressable accessibilityRole="button" aria-expanded={expanded} onPress={() => setSelected(expanded ? undefined : partner.id)}
            style={({ pressed }) => [styles.summary, pressed && styles.pressed]}>
            <CategoryIcon category={partner.category} />
            <View style={styles.copy}>
              <Text style={styles.title}>{partner.name}</Text>
              {campaignCount > 0 ? <Text style={styles.meta}>{campaignCount} kampanya</Text>
                : !expanded && <Text style={styles.meta}>{partner.address}</Text>}
            </View>
            <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={color.muted} aria-hidden />
          </Pressable>
          {expanded && <View style={styles.details}>
            <OfferLocation place={partner} openMap={() => openMap(partner.id)} />
            {campaignCount > 0 && <Pressable accessibilityRole="button" style={styles.directions}
              onPress={() => { switchSection('Kampanyalar'); setQuery(partner.name) }}>
              <Text style={styles.linkText}>Kampanyaları gör</Text>
            </Pressable>}
          </View>}
        </View>
      })}
    </>}
    </>}
  </View>
}

function Category({ label, active, choose }: { label: string; active: boolean; choose: () => void }) {
  return <Pressable accessibilityRole="button" aria-pressed={active} onPress={choose} style={[styles.filter, active && styles.active]}>
    <Text style={[styles.filterText, active && styles.activeText]}>{label}</Text>
  </Pressable>
}

function CategoryIcon({ category }: { category: OfferCategory }) {
  return <View style={styles.icon} aria-hidden><Feather name={icons[category]} size={20} color={color.action} /></View>
}

function OfferLocation({ place, openMap }: { place: Pick<CampusPartner, 'address' | 'latitude' | 'longitude'>; openMap: () => void }) {
  return <View style={styles.detailLine}>
    <Text style={[styles.meta, styles.address]}>{place.address}</Text>
    <IconButton icon="map-pin" label="Haritada gör" onPress={openMap} tinted />
    <Link href={`https://www.google.com/maps/dir/?api=1&destination=${place.latitude},${place.longitude}&travelmode=walking`}
      target="_blank" rel="noopener noreferrer" asChild>
      <Pressable accessibilityRole="link" accessibilityLabel="Yol tarifi, Google Haritalar" style={styles.directionsIcon}>
        <Feather name="navigation" size={20} color={color.action} aria-hidden />
      </Pressable>
    </Link>
  </View>
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 12, borderWidth: 1, borderColor: color.field, backgroundColor: color.surface, borderRadius: 10 },
  searchInput: { flex: 1, minWidth: 0, minHeight: 48, paddingVertical: 10, paddingRight: 8, color: color.ink, fontSize: 16 },
  clear: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: { paddingHorizontal: 14, borderRadius: 22, minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: color.line, userSelect: 'none' },
  active: { backgroundColor: color.action, borderColor: color.action },
  filterText: { color: color.ink, fontWeight: '700', fontSize: 14 },
  activeText: { color: color.surface },
  campaignRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  campaignCopy: { flex: 1, minWidth: 0 },
  bookmark: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  feedback: { color: color.action, fontSize: 14 },
  feedbackError: { color: color.danger, fontSize: 14 },
  reminder: { borderTopWidth: 1, borderColor: color.line, paddingBottom: 3 },
  row: { borderBottomWidth: 1, borderColor: color.line },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10, paddingHorizontal: 3, minHeight: 76 },
  pressed: { opacity: .78 },
  icon: { width: 42, height: 42, borderRadius: 9, backgroundColor: color.tint, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  business: { color: color.muted, fontSize: 13, fontWeight: '700' },
  title: { color: color.ink, fontSize: 17, fontWeight: '800', letterSpacing: -.2 },
  details: { backgroundColor: color.surface, padding: 15, gap: 10, borderTopWidth: 1, borderColor: color.line },
  detailLine: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  address: { flex: 1, minWidth: 0 },
  body: { color: color.body, fontSize: 15, lineHeight: 22 },
  terms: { color: color.body, fontSize: 14, lineHeight: 21 },
  meta: { color: color.muted, fontSize: 13, flexShrink: 1 },
  directionsIcon: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: color.tint },
  directions: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  linkText: { color: color.action, fontWeight: '800', flexShrink: 1 },
  codeBox: { backgroundColor: color.tint, padding: 10, gap: 4, borderRadius: 8 },
  code: { color: color.ink, fontWeight: '800', fontSize: 18 },
})
