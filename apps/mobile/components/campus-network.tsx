import Feather from '@expo/vector-icons/Feather'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import {
  applicationLabels, dayKey, dayLabel, endOfSlot, maxListingPrice, money, parseMoney, timeLabel,
  preferredSport, studentSports, type Facility, type StudentSport, type Application, type Listing, type Operations, type Reservation, type SupabaseClient,
} from '@zemin/pilot'
import { Button, Disclosure, EmptyState, Field, IconButton, SectionTabs } from './student-controls'
import { listingUrl, shareListing } from './share-listing'
import { CalendarFeedback, useSlotCalendar } from './slot-calendar'
import { TeamConversation, TeamInbox } from './team-messages'
import type { useTeamInbox } from './use-team-inbox'
import { color, displayFont } from './theme'

const sections = ['Keşfet', 'İlanlarım', 'Başvurularım', 'Mesajlar'] as const
const sectionTitles = { İlanlarım: 'İlanlar', Başvurularım: 'Başvurular' }
export type NetworkSection = typeof sections[number]
type ComposerState = Reservation | 'picker' | null

type Props = {
  renderHeader: (filter?: ReactNode) => ReactNode
  client: SupabaseClient
  inbox: ReturnType<typeof useTeamInbox>
  scrollToTop: () => void
  facilityFilter?: { id: string; name: string }
  sharedId?: string
  closeSharedListing: () => void
  demoMode: boolean
  facilities: Facility[]
  preferredSports: StudentSport[]
  clearFacilityFilter: () => void
  openWallet: () => void
  listings: Listing[]
  applications: Application[]
  upcoming: Reservation[]
  now: number
  balance: number
  busy: boolean
  section: NetworkSection
  setSection: (section: NetworkSection) => void
  composer: ComposerState
  setComposer: (state: ComposerState) => void
  openFacilities: () => void
  openMap: (facilityId: string) => void
  apply: (listing: Listing) => void
  decide: (id: string, accepted: boolean) => void
  withdraw: (application: Application, listing: Listing) => void
  publish: (payload: Operations['create_listing']) => Promise<boolean>
  /** Receives the create-listing action while it is available, so the screen can offer it within thumb reach. */
  reportCreate: (create: (() => void) | undefined) => void
}

function schedule(startsAt: string) {
  return `${dayLabel(startsAt)} · ${timeLabel(startsAt)}–${timeLabel(endOfSlot(startsAt))}`
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]!.toLocaleUpperCase('tr')).join('')
}

// Who is already on the pitch and how many places are left, as seats rather than a count.
function Seats({ owner, filled, capacity }: { owner: string; filled: number; capacity: number }) {
  const open = Math.max(0, capacity - filled)
  const label = `${owner} ve ${filled} oyuncu katıldı, ${open ? `${open} boş yer` : 'boş yer yok'}`
  return <View style={styles.seats} accessibilityRole="image" accessibilityLabel={label}>
    <View style={[styles.seat, styles.ownerSeat]}><Text style={styles.ownerInitials}>{initials(owner)}</Text></View>
    {Array.from({ length: filled }, (_, index) => <View key={`f${index}`} style={[styles.seat, styles.filledSeat]}>
      <Feather name="user" size={14} color={color.surface} />
    </View>)}
    {Array.from({ length: open }, (_, index) => <View key={`o${index}`} style={[styles.seat, styles.openSeat]} />)}
  </View>
}

function ListingShare({ id, facility }: { id: string; facility: string }) {
  const sharing = useRef(false)
  const [status, setStatus] = useState<'copied' | 'error' | { url: string }>()

  async function share() {
    if (sharing.current) return
    sharing.current = true
    setStatus(undefined)
    try {
      const url = listingUrl(id)
      const result = await shareListing(url)
      if (result === 'copied') setStatus('copied')
      else if (result === 'manual') setStatus({ url })
    } catch {
      setStatus('error')
    } finally {
      sharing.current = false
    }
  }

  return <>
    <IconButton icon="share-2" label={`${facility} ilanını paylaş`} onPress={() => void share()} />
    {status === 'copied' && <Text style={styles.shareFeedback} role="status" accessibilityLiveRegion="polite">Bağlantı kopyalandı.</Text>}
    {status === 'error' && <Text style={[styles.shareFeedback, styles.error]} role="alert">Bağlantı paylaşılamadı. Tekrar dene.</Text>}
    {typeof status === 'object' && <View style={styles.shareFeedback}>
      <Text style={styles.muted} role="status" accessibilityLiveRegion="polite">Bağlantıyı seçip kopyala.</Text>
      <TextInput accessibilityLabel="İlan bağlantısı" editable={false} selectTextOnFocus value={status.url} style={styles.shareLink} />
    </View>}
  </>
}

function ListingComposer({ reservation, busy, close, publish }: {
  reservation: Reservation
  busy: boolean
  close: () => void
  publish: Props['publish']
}) {
  const [places, setPlaces] = useState('1')
  const [fee, setFee] = useState('50')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  async function submit() {
    const price = parseMoney(fee)
    const capacity = Number(places)
    if (price === null || price < 500 || price > 10000000 || !Number.isInteger(capacity)
      || capacity < 1 || capacity > 30 || !description.trim() || description.trim().length > 300) {
      setError('1–30 oyuncu, 5–100.000 TL katılım tutarı ve en fazla 300 karakter açıklama gir.')
      return
    }
    if (price > maxListingPrice(reservation.price, capacity)) {
      setError(`${capacity} oyuncu için kişi başı en fazla ${money(maxListingPrice(reservation.price, capacity))} isteyebilirsin.`)
      return
    }
    setError('')
    await publish({ id: reservation.id, capacity, price, description: description.trim() })
  }

  return <View style={styles.stack}>
    <Text accessibilityRole="header" style={styles.heading}>Yeni ilan</Text>
    <View style={styles.reservationContext}>
      <Text style={styles.contextTitle}>{reservation.facility_name}</Text>
      <Text style={styles.contextMeta}>{schedule(reservation.starts_at)}</Text>
    </View>
    <View style={styles.stack}>
      <Field label="Aranan oyuncu sayısı" value={places} change={setPlaces} mode="numeric" />
      <Field label="Kişi başı katılım (TL)" value={fee} change={setFee} mode="decimal" />
      <Field label="İlan açıklaması" value={description} change={setDescription} multiline maxLength={300} />
      <Text style={styles.muted}>5 TL test hizmet bedeli dahil.{Number.isInteger(Number(places)) && Number(places) >= 1 && Number(places) <= 30
        ? ` Kişi başı en fazla ${money(maxListingPrice(reservation.price, Number(places)))}: oyuncular saha ücretini paylaşır, kâr bırakmaz.` : ''}</Text>
      {error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <View style={styles.actions}>
        <Button label="İlanı yayımla" disabled={busy} onPress={() => void submit()} />
        <Button label="Vazgeç" secondary disabled={busy} onPress={close} />
      </View>
    </View>
  </View>
}

export function CampusNetwork({ renderHeader, client, inbox, scrollToTop, facilityFilter, sharedId, closeSharedListing, demoMode, facilities, preferredSports, clearFacilityFilter, openWallet, listings, applications, upcoming, now, balance, busy, section, setSection, composer, setComposer, openFacilities, openMap, apply, decide, withdraw, publish, reportCreate }: Props) {
  const [conversation, setConversation] = useState<string>()
  const [showSports, setShowSports] = useState(false)
  const [selectedSport, setSelectedSport] = useState<string>()
  const [selectedDay, setSelectedDay] = useState<string>()
  const calendar = useSlotCalendar('team')
  const facilityId = facilityFilter?.id
  useEffect(() => { setSelectedSport(undefined); setSelectedDay(undefined) }, [section, facilityId])
  function openConversation(id: string) {
    setConversation(id)
    scrollToTop()
  }

  function switchSection(next: NetworkSection) {
    setConversation(undefined)
    setSection(next)
    scrollToTop()
    if (next === 'Mesajlar') void inbox.refresh()
  }

  const eligible = upcoming.filter(item => !item.listing_id)
  const requestsByListing = new Map<string, Application[]>()
  const myRequests = new Map<string, Application>()
  for (const request of applications) {
    if (request.mine) myRequests.set(request.listing, request)
    else {
      const group = requestsByListing.get(request.listing)
      if (group) group.push(request)
      else requestsByListing.set(request.listing, [request])
    }
  }

  const open = (item: Listing) => item.status === 'open' && Date.parse(item.starts_at) > now
  const visible = listings.filter(item => {
    if (sharedId) return item.id === sharedId && open(item)
    if (section === 'İlanlarım') return item.mine
    if (section === 'Başvurularım') return myRequests.has(item.id)
    return open(item) && !item.mine && !myRequests.has(item.id) && (!facilityFilter || item.facility_id === facilityFilter.id)
  })
  const facilitiesById = new Map(facilities.map(facility => {
    const sport = preferredSport(facility.sport)
    return [facility.id, { mapKey: facility.campus_map_key, sport, label: sport ? studentSports[sport] : facility.sport.trim() }]
  }))
  const sportLabel = (listing: Listing) => facilitiesById.get(listing.facility_id)?.label
  const explore = section === 'Keşfet' && !sharedId && !facilityFilter
  const activeSport = explore ? selectedSport : undefined
  const availableDays = new Map<string, string>()
  if (explore) for (const item of visible) {
    if (open(item)) availableDays.set(dayKey(item.starts_at), dayLabel(item.starts_at))
  }
  // A day whose last open listing disappeared (e.g. after applying) no longer filters anything.
  const activeDay = explore && selectedDay && availableDays.has(selectedDay) ? selectedDay : undefined
  const active = visible.filter(item => open(item)
    && (!activeSport || sportLabel(item) === activeSport)
    && (!activeDay || dayKey(item.starts_at) === activeDay))
  const availableSports = new Set<string>()
  if (explore) for (const item of visible) {
    const sport = sportLabel(item)
    if (sport) availableSports.add(sport)
  }
  if (activeSport) availableSports.add(activeSport)
  const showSportFilter = explore && (availableSports.size > 1 || !!activeSport)
  // The dashboard supplies chronological order. Put past decisions at the end.
  const matches = (listing: Listing) => {
    const sport = facilitiesById.get(listing.facility_id)?.sport
    return sport !== undefined && preferredSports.includes(sport)
  }
  const personalized = explore && !activeSport && active.some(matches)
  if (personalized) active.sort((a, b) => Number(matches(b)) - Number(matches(a)) || Date.parse(a.starts_at) - Date.parse(b.starts_at))
  const ordered = [...active, ...visible.filter(item => !open(item))]
  const firstPast = active.length

  // Hooks stay above the early returns below: the composer and conversation views return before the list.
  const startListing = () => setComposer(eligible.length === 1 ? eligible[0] : 'picker')
  const showCreate = section !== 'Başvurularım' && (visible.length > 0 || (section === 'Keşfet' && !!facilityFilter))
  const startRef = useRef(startListing)
  startRef.current = startListing
  const canCreate = !sharedId && showCreate && !composer && !conversation && section !== 'Mesajlar'
  useEffect(() => {
    reportCreate(canCreate ? () => startRef.current() : undefined)
    return () => reportCreate(undefined)
  }, [canCreate, reportCreate])

  if (composer === 'picker') return <View style={styles.stack}>
    {renderHeader()}
    <View style={styles.subheader}>
      <IconButton label="Geri dön" icon="arrow-left" onPress={() => setComposer(null)} />
      <Text accessibilityRole="header" style={styles.heading}>Rezervasyon seç</Text>
    </View>
    {eligible.length === 0 ? <EmptyState icon="calendar" title="İlana uygun rezervasyon yok">
      <Button label="Tesisleri gör" onPress={openFacilities} />
    </EmptyState> : <View style={styles.pickerList}>
      {eligible.map(reservation => <Pressable key={reservation.id} accessibilityRole="button"
        accessibilityLabel={`${reservation.facility_name}, ${schedule(reservation.starts_at)}`}
        onPress={() => setComposer(reservation)} style={({ pressed }) => [styles.pickerRow, pressed && styles.pressed]}>
        <View style={styles.grow}>
          <Text style={styles.title}>{reservation.facility_name}</Text>
          <Text style={styles.muted}>{schedule(reservation.starts_at)}</Text>
        </View>
        <Feather name="chevron-right" color={color.action} size={20} accessible={false} />
      </Pressable>)}
    </View>}
  </View>

  if (composer) return <View style={styles.stack}>
    {renderHeader()}
    <ListingComposer key={composer.id} reservation={composer} busy={busy}
      close={() => setComposer(null)} publish={async payload => {
        const ok = await publish(payload)
        if (ok) {
          setSection('İlanlarım')
          setComposer(null)
        }
        return ok
      }} />
  </View>

  if (conversation) return <View style={styles.stack}>
    {renderHeader()}
    <TeamConversation key={conversation} client={client} application={conversation}
      close={() => { setConversation(undefined); scrollToTop() }} onRead={inbox.refresh} />
  </View>

  const networkTabs = <SectionTabs items={sections} selected={section} onSelect={switchSection} label="Takım ilanları görünümü"
    titles={sectionTitles} itemCount={item => item === 'Mesajlar' ? inbox.unread : 0} />
  if (section === 'Mesajlar') return <View style={styles.stack}>
    {renderHeader()}
    {networkTabs}
    <TeamInbox inbox={inbox} open={openConversation} />
  </View>

  const emptyLabel = section === 'Keşfet' ? (facilityFilter ? 'Bu tesiste açık ilan yok'
    : activeSport && activeDay ? 'Bu spor ve gün için açık ilan yok'
      : activeSport ? 'Bu spor dalında açık ilan yok'
        : activeDay ? 'Bu gün için açık ilan yok' : 'Açık ilan yok')
    : section === 'İlanlarım' ? 'Henüz ilan açmadın' : 'Henüz başvurun yok'
  const sportToggle = showSportFilter || availableDays.size > 1 ? <IconButton icon="filter" label="Spor ve gün filtresi"
    tinted={showSports || !!activeSport || !!activeDay} expanded={showSports} onPress={() => setShowSports(current => !current)} /> : undefined

  return <View style={styles.stack}>
    {renderHeader(sportToggle)}
    {sharedId ? <View style={styles.subheader}>
      <IconButton label="Tüm ilanlara dön" icon="arrow-left" onPress={closeSharedListing} />
      <Text accessibilityRole="header" style={styles.heading}>Takım ilanı</Text>
    </View> : networkTabs}
    {sportToggle && showSports && <View accessibilityRole="group" accessibilityLabel="İlan filtreleri" style={styles.sportFilters}>
      {[
        ...(showSportFilter ? [{ kind: 'sport' as const, label: 'Tüm sporlar', key: undefined }] : []),
        ...Array.from(availableSports).sort((a, b) => a.localeCompare(b, 'tr')).map(label => ({ kind: 'sport' as const, label, key: undefined })),
        ...Array.from(availableDays, ([key, label]) => ({ kind: 'day' as const, label, key })),
      ].map(({ kind, label, key }) => {
        const isDay = kind === 'day'
        const chosen = isDay ? key === activeDay : label === (activeSport ?? 'Tüm sporlar')
        return <Pressable key={(isDay ? 'day-' : 'sport-') + label} accessibilityRole="button" aria-pressed={chosen}
          onPress={() => isDay ? setSelectedDay(chosen ? undefined : key) : setSelectedSport(label === 'Tüm sporlar' ? undefined : label)}
          style={({ pressed }) => [styles.sportChip, chosen && styles.sportChipActive, pressed && styles.pressed]}>
          {chosen && <Feather name="check" size={15} color={color.action} aria-hidden />}
          <Text style={styles.sportLabel}>{label}</Text>
        </Pressable>
      })}
      {activeSport || activeDay ? <Pressable accessibilityRole="button" onPress={() => { setSelectedSport(undefined); setSelectedDay(undefined) }}
        style={({ pressed }) => [styles.sportChip, pressed && styles.pressed]}>
        <Text style={styles.sportLabel}>Filtreyi temizle</Text>
      </Pressable> : null}
    </View>}
    {(activeSport || activeDay) && !showSports && <Pressable accessibilityRole="button" accessibilityLabel="İlan filtrelerini temizle"
      onPress={() => { setSelectedSport(undefined); setSelectedDay(undefined) }}
      style={({ pressed }) => [styles.sportChip, styles.sportChipActive, styles.appliedSport, pressed && styles.pressed]}>
      <Text style={styles.sportLabel}>{[activeSport, activeDay && (availableDays.get(activeDay) ?? activeDay)].filter(Boolean).join(' · ')}</Text>
      <Feather name="x" size={16} color={color.action} aria-hidden />
    </Pressable>}
    {section === 'Keşfet' && facilityFilter && <View style={styles.facilityFilter}>
      <View style={styles.grow}>
        <Text style={styles.title}>{facilityFilter.name}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Tesis filtresini temizle" onPress={clearFacilityFilter} style={styles.filterClose}>
        <Feather name="x" size={19} color={color.action} aria-hidden />
      </Pressable>
    </View>}
    {sharedId && ordered.length === 0 && <EmptyState icon="users" title="Bu ilan artık açık değil" />}
    {!sharedId && ordered.length === 0 && <View style={styles.empty}>
      <View style={styles.subheader}>
        <Feather name={section === 'Başvurularım' ? 'file-text' : 'users'} size={19} color={color.muted} aria-hidden />
        <Text accessibilityRole="header" style={styles.emptyTitle}>{emptyLabel}</Text>
      </View>
      {activeSport || activeDay ? <Pressable accessibilityRole="button" onPress={() => { setSelectedSport(undefined); setSelectedDay(undefined) }}
        style={({ pressed }) => [styles.sportChip, pressed && styles.pressed]}>
        <Text style={styles.sportLabel}>Filtreleri temizle</Text>
      </Pressable> : section === 'Keşfet' && facilityFilter
        ? <Button label="Tüm ilanları gör" secondary onPress={clearFacilityFilter} />
        : section === 'Başvurularım'
          ? <Button label="Açık ilanları gör" secondary onPress={() => switchSection('Keşfet')} />
          : eligible.length > 0
            ? <Button label="İlan aç" onPress={startListing} disabled={busy} />
            : <Button label="Tesisleri gör" secondary onPress={openFacilities} />}
    </View>}
    {ordered.map((item, index) => {
      const request = myRequests.get(item.id)
      const incoming = requestsByListing.get(item.id) ?? []
      const isOpen = open(item)
      const remaining = Math.max(0, item.capacity - item.filled)
      const mapKey = facilitiesById.get(item.facility_id)?.mapKey
      const canAddToCalendar = isOpen && request?.status === 'accepted'
      return <View key={item.id} style={styles.listingGroup}>
        {index === firstPast && <Text accessibilityRole="header" style={styles.historyTitle}>
          {section === 'İlanlarım' ? 'Geçmiş ilanlar' : 'Geçmiş etkinlikler'}
        </Text>}
        <View style={styles.listing}>
          <View style={styles.listingHead}>
            <View style={styles.grow}>
              <Text accessibilityRole="header" style={styles.title}>{item.facility_name}</Text>
              <Text style={styles.muted}>{schedule(item.starts_at)}</Text>
            </View>
            <Text style={[styles.listingStatus, !isOpen && styles.closedStatus]}>{request ? applicationLabels[request.status]
              : isOpen ? item.mine ? `${item.filled}/${item.capacity} dolu` : remaining ? `${remaining} boş yer` : 'Dolu'
                : item.status === 'cancelled' ? 'İptal edildi' : 'Kapalı'}</Text>
          </View>
          <Text style={styles.body}>{item.description}</Text>
          {isOpen && item.capacity <= 12 && <Seats owner={item.owner_name} filled={item.filled} capacity={item.capacity} />}
          <View style={styles.listingFoot}>
            <View style={styles.grow}>
              {!item.mine && <Text style={styles.muted}>{item.owner_name}</Text>}
              <Text style={styles.amount}>{money(request?.price ?? item.price)} <Text style={styles.muted}>/ kişi</Text></Text>
            </View>
            {!item.mine && !request && isOpen && remaining > 0 && <Button label="Başvur"
              disabled={busy || balance < item.price} onPress={() => apply(item)} />}
            {!item.mine && !request && isOpen && remaining === 0 && <Button label="Dolu" disabled onPress={() => {}} />}
            {mapKey && <IconButton icon="map-pin" label={`${item.facility_name} haritada gör`} onPress={() => openMap(mapKey)} />}
            {canAddToCalendar && <IconButton icon="calendar" label="Takım etkinliğini takvime ekle"
              disabled={!!calendar.pending} busy={calendar.pending === item.id}
              onPress={() => void calendar.exportSlot(item, !!mapKey)} />}
            {isOpen && (!demoMode || !item.mine) && <ListingShare id={item.id} facility={item.facility_name} />}
          </View>
          {canAddToCalendar && <CalendarFeedback id={item.id} feedback={calendar.feedback} />}
          {!item.mine && !request && isOpen && remaining > 0 && balance < item.price && (
            <View style={styles.actions}>
              <Text style={styles.error}>Yetersiz test bakiyesi.</Text>
              <Button label="Cüzdanı aç" secondary onPress={openWallet} />
            </View>
          )}
          {request && isOpen && (request.status === 'pending' || request.status === 'accepted') && <View style={styles.actions}>
            <Button label="Hazır mesaj" secondary onPress={() => openConversation(request.id)} />
            {request.status === 'pending' && <Button label="Başvuruyu geri çek" secondary disabled={busy}
              onPress={() => withdraw(request, item)} />}
          </View>}
          {item.mine && incoming.length > 0 && <Disclosure label={`Başvurular · ${incoming.length}`}>
            {[...incoming.filter(entry => entry.status === 'pending'), ...incoming.filter(entry => entry.status !== 'pending')].map(entry =>
              <View key={entry.id} style={styles.request}>
                <View style={styles.requestLabel}>
                  <Text style={styles.body}>{entry.student_name}</Text>
                  <Text style={styles.muted}>{applicationLabels[entry.status]}</Text>
                </View>
                {isOpen && (entry.status === 'pending' || entry.status === 'accepted') && <View style={styles.actions}>
                  {entry.status === 'pending' && <>
                    <Button label="Kabul et" disabled={busy || remaining === 0} onPress={() => decide(entry.id, true)} />
                    <Button label="Reddet" secondary disabled={busy} onPress={() => decide(entry.id, false)} />
                  </>}
                  <Button label="Hazır mesaj" secondary onPress={() => openConversation(entry.id)} />
                </View>}
              </View>)}
          </Disclosure>}
        </View>
      </View>
    })}
  </View>
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  heading: { color: color.ink, fontFamily: displayFont, fontSize: 26, flexShrink: 1 },
  title: { color: color.ink, fontSize: 17, fontWeight: '800' },
  muted: { color: color.muted, fontSize: 13, lineHeight: 19 },
  body: { color: color.body, fontSize: 15, lineHeight: 21 },
  facilityFilter: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: color.line, paddingLeft: 10, borderRadius: 9, backgroundColor: color.tint },
  filterClose: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  sportFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sportChip: { minWidth: 44, minHeight: 44, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 11, paddingVertical: 5, borderWidth: 1, borderColor: color.line, borderRadius: 8 },
  sportChipActive: { borderColor: color.action, backgroundColor: color.tint },
  appliedSport: { alignSelf: 'flex-start' },
  sportLabel: { flexShrink: 1, color: color.ink, fontWeight: '700', fontSize: 13 },
  subheader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  empty: { gap: 10, paddingVertical: 10 },
  emptyTitle: { flexShrink: 1, color: color.muted, fontSize: 15, fontWeight: '700' },
  reservationContext: { backgroundColor: color.forest, borderRadius: 12, padding: 14, gap: 4 },
  contextTitle: { color: color.surface, fontSize: 17, fontWeight: '800' },
  contextMeta: { color: color.onDark, fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pickerList: { borderTopWidth: 1, borderColor: color.line },
  pickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 11, borderBottomWidth: 1, borderColor: color.line },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  pressed: { opacity: 0.7 },
  listingGroup: { gap: 8 },
  listing: { gap: 8, paddingBottom: 13, borderBottomWidth: 1, borderColor: color.line },
  historyTitle: { color: color.muted, fontFamily: displayFont, fontSize: 22, marginTop: 4 },
  closedStatus: { backgroundColor: color.booked, color: color.muted },
  listingHead: { flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 },
  listingStatus: { color: color.action, backgroundColor: color.tint, borderRadius: 5, paddingHorizontal: 7, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  seats: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  seat: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  ownerSeat: { backgroundColor: color.forest },
  ownerInitials: { color: color.accent, fontSize: 13, fontWeight: '800' },
  filledSeat: { backgroundColor: color.action },
  openSeat: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.field },
  listingFoot: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  shareFeedback: { flexBasis: '100%', color: color.action, fontSize: 13 },
  shareLink: { color: color.ink, borderWidth: 1, borderColor: color.line, borderRadius: 8, paddingHorizontal: 9, minHeight: 44, fontSize: 16 },
  amount: { color: color.ink, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  request: { gap: 5, paddingVertical: 2 },
  requestLabel: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  error: { color: color.danger, fontSize: 13 },
})
