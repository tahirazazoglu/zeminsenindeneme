import Feather from '@expo/vector-icons/Feather'
import { Fragment, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import {
  dayKey, dayLabel, endOfSlot, listingServiceFee, maxListingPrice, money, timeLabel,
  preferredSport, studentSports, type Facility, type StudentSport, type Application, type Listing, type Operations, type Reservation, type SupabaseClient,
} from '@zemin/pilot'
import { BottomSheet } from './bottom-sheet'
import { Button, EmptyState, Field, SectionTabs } from './student-controls'
import { listingUrl, shareListing } from './share-listing'
import { CalendarFeedback, useSlotCalendar } from './slot-calendar'
import { TeamConversation } from './team-messages'
import type { useTeamInbox } from './use-team-inbox'
import { color, displayFont } from './theme'

// A match lives in one place: open matches to join, and the student's own (opened, joined or asked to join).
const sections = ['Açık maçlar', 'Maçlarım'] as const
export type NetworkSection = typeof sections[number]
export type ComposerState = Reservation | 'picker' | null
type Inbox = ReturnType<typeof useTeamInbox>
type Icon = ComponentProps<typeof Feather>['name']

/** How the student's own request reads to them, in plain words rather than application states. */
export const requestLabels: Record<Application['status'], string> = {
  pending: 'Onay bekliyor', accepted: 'Maçtasın', rejected: 'Kabul edilmedi', withdrawn: 'Vazgeçtin',
  refunded: 'İade edildi', expired: 'Yanıt gelmedi', settled: 'Oynandı',
}
/** How a player's request reads to the match owner. */
const playerLabels: Record<Application['status'], string> = {
  pending: 'Katılmak istiyor', accepted: 'Maçta', rejected: 'Kabul edilmedi', withdrawn: 'Vazgeçti',
  refunded: 'İade edildi', expired: 'Yanıt verilmedi', settled: 'Oynadı',
}

export function schedule(startsAt: string) {
  return `${dayLabel(startsAt)} · ${timeLabel(startsAt)}–${timeLabel(endOfSlot(startsAt))}`
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]!.toLocaleUpperCase('tr')).join('')
}

const isOpen = (item: Listing, now: number) => item.status === 'open' && Date.parse(item.starts_at) > now

function sportOf(facilities: Facility[], listing: Listing) {
  const facility = facilities.find(item => item.id === listing.facility_id)
  const sport = facility && preferredSport(facility.sport)
  return { mapKey: facility?.campus_map_key, sport, label: sport ? studentSports[sport] : facility?.sport.trim() }
}

function statusFor(item: Listing, request: Application | undefined, waiting: number, now: number) {
  if (request) return requestLabels[request.status]
  if (!isOpen(item, now)) return item.status === 'cancelled' ? 'İptal edildi' : 'Bitti'
  if (item.mine) return waiting ? `${waiting} kişi katılmak istiyor` : `${item.filled}/${item.capacity} katıldı`
  const remaining = Math.max(0, item.capacity - item.filled)
  return remaining ? `${remaining} boş yer` : 'Dolu'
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

/** Hours the student is already busy at: their bookings and matches they are in or waiting for. */
export function busyHours(upcoming: Reservation[], listings: Listing[], applications: Application[]) {
  const hours = new Set(upcoming.map(item => item.starts_at))
  for (const request of applications) {
    if (!request.mine || (request.status !== 'pending' && request.status !== 'accepted')) continue
    const listing = listings.find(item => item.id === request.listing)
    if (listing) hours.add(listing.starts_at)
  }
  return hours
}

function joinLabel(item: Listing) {
  return item.approval ? 'İstek gönder' : 'Katıl'
}

type ListProps = {
  renderHeader: () => ReactNode
  inbox: Inbox
  facilityFilter?: { id: string; name: string }
  sharedId?: string
  closeSharedListing: () => void
  facilities: Facility[]
  preferredSports: StudentSport[]
  clearFacilityFilter: () => void
  listings: Listing[]
  applications: Application[]
  upcoming: Reservation[]
  now: number
  balance: number
  busy: boolean
  section: NetworkSection
  setSection: (section: NetworkSection) => void
  openMatch: (id: string) => void
  apply: (listing: Listing) => void
  /** Starts finding players: the reservation picker or the form, in a sheet over this screen. */
  findPlayers: () => void
  scrollToTop: () => void
  /** Receives the find-players action while it is available, so the screen can offer it within thumb reach. */
  reportCreate: (create: (() => void) | undefined) => void
}

export function CampusNetwork({ renderHeader, inbox, facilityFilter, sharedId, closeSharedListing, facilities, preferredSports, clearFacilityFilter, listings, applications, upcoming, now, balance, busy, section, setSection, openMatch, apply, findPlayers, scrollToTop, reportCreate }: ListProps) {
  const [selectedSport, setSelectedSport] = useState<string>()
  const [selectedDay, setSelectedDay] = useState<string>()
  // A busy campus has hundreds of open matches: show them a page at a time.
  const [limit, setLimit] = useState(pageSize)
  const facilityId = facilityFilter?.id
  useEffect(() => { setSelectedSport(undefined); setSelectedDay(undefined) }, [section, facilityId])
  useEffect(() => { setLimit(pageSize) }, [section, facilityId, selectedSport, selectedDay])

  const canCreate = !sharedId
  const createRef = useRef(findPlayers)
  createRef.current = findPlayers
  useEffect(() => {
    reportCreate(canCreate ? () => createRef.current() : undefined)
    return () => reportCreate(undefined)
  }, [canCreate, reportCreate])

  const myRequests = new Map(applications.filter(item => item.mine).map(item => [item.listing, item]))
  const taken = busyHours(upcoming, listings, applications)
  const waiting = new Map<string, number>()
  for (const item of applications) if (!item.mine && item.status === 'pending') waiting.set(item.listing, (waiting.get(item.listing) ?? 0) + 1)
  const unreadByListing = new Map<string, number>()
  for (const thread of inbox.items) {
    const listing = applications.find(item => item.id === thread.application)?.listing
    if (listing && thread.unread) unreadByListing.set(listing, (unreadByListing.get(listing) ?? 0) + thread.unread)
  }

  const mine = section === 'Maçlarım'
  const visible = listings.filter(item => {
    if (sharedId) return item.id === sharedId && isOpen(item, now)
    if (mine) return item.mine || myRequests.has(item.id)
    return isOpen(item, now) && !item.mine && (!facilityFilter || item.facility_id === facilityFilter.id)
  })
  const explore = !mine && !sharedId && !facilityFilter
  const sportLabel = (item: Listing) => sportOf(facilities, item).label
  const availableSports = new Set<string>()
  const availableDays = new Map<string, string>()
  if (explore) for (const item of visible) {
    const sport = sportLabel(item)
    if (sport) availableSports.add(sport)
    availableDays.set(dayKey(item.starts_at), dayLabel(item.starts_at))
  }
  const activeSport = explore && selectedSport && availableSports.has(selectedSport) ? selectedSport : undefined
  // A day whose last open match disappeared no longer filters anything.
  const activeDay = explore && selectedDay && availableDays.has(selectedDay) ? selectedDay : undefined
  // In Maçlarım, matches the student was turned down for or left are kept apart from the ones they are in.
  const closedRequest = (item: Listing) => mine && !item.mine
    && ['rejected', 'withdrawn', 'refunded', 'expired'].includes(myRequests.get(item.id)?.status ?? '')
  const endedRequests = mine ? visible.filter(item => isOpen(item, now) && closedRequest(item)) : []
  const upcomingItems = visible.filter(item => isOpen(item, now) && !closedRequest(item)
    && (!activeSport || sportLabel(item) === activeSport)
    && (!activeDay || dayKey(item.starts_at) === activeDay))
  const preferred = (item: Listing) => {
    const sport = sportOf(facilities, item).sport
    return sport !== undefined && preferredSports.includes(sport)
  }
  // Soonest first; among matches at the same hour the student's sports lead. Sorting by sport first buried a
  // match starting in half an hour behind dozens of later ones on a busy campus.
  const hour = (item: Listing) => Math.floor(Date.parse(item.starts_at) / 3_600_000)
  if (explore && !activeSport) upcomingItems.sort((a, b) => hour(a) - hour(b)
    || Number(preferred(b)) - Number(preferred(a)) || Date.parse(a.starts_at) - Date.parse(b.starts_at))
  const past = mine ? visible.filter(item => !isOpen(item, now)).sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at)) : []

  function switchSection(next: NetworkSection) {
    setSection(next)
    scrollToTop()
  }

  const clearFilters = () => { setSelectedSport(undefined); setSelectedDay(undefined) }
  const sportChips = Array.from(availableSports).sort((a, b) => a.localeCompare(b, 'tr')).map(label => ({ kind: 'sport' as const, label, key: label }))
  const dayChips = Array.from(availableDays, ([key, label]) => ({ kind: 'day' as const, label, key }))
    .sort((a, b) => a.key.localeCompare(b.key))
  const showFilters = explore && (availableSports.size > 1 || availableDays.size > 1)
  const emptyLabel = mine ? 'Henüz maçın yok'
    : facilityFilter ? 'Bu tesiste açık maç yok'
      : activeSport || activeDay ? 'Bu seçimle açık maç yok' : 'Şu an açık maç yok'

  return <View style={styles.stack}>
    {renderHeader()}
    {sharedId ? <View style={styles.subheader}>
      <Pressable accessibilityRole="button" onPress={closeSharedListing} style={({ pressed }) => [styles.textLink, pressed && styles.pressed]}>
        <Feather name="arrow-left" size={18} color={color.action} aria-hidden />
        <Text style={styles.textLinkLabel}>Tüm maçlar</Text>
      </Pressable>
    </View> : <SectionTabs items={sections} selected={section} onSelect={switchSection} label="Maç listesi"
      itemCount={item => item === 'Maçlarım' ? inbox.unread : 0} />}
    {showFilters && <View accessibilityRole="group" accessibilityLabel="Maç filtreleri" style={styles.filterRows}>
      {[sportChips, dayChips].filter(row => row.length > 1).map((row, index) =>
        <ScrollView key={index} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {row.map(({ kind, label, key }) => {
            const chosen = kind === 'sport' ? activeSport === key : activeDay === key
            return <Pressable key={kind + key} accessibilityRole="button" aria-pressed={chosen}
              onPress={() => kind === 'sport' ? setSelectedSport(chosen ? undefined : key) : setSelectedDay(chosen ? undefined : key)}
              style={({ pressed }) => [styles.chip, chosen && styles.chipActive, pressed && styles.pressed]}>
              {chosen && <Feather name="check" size={15} color={color.surface} aria-hidden />}
              <Text style={[styles.chipLabel, chosen && styles.chipLabelActive]}>{label}</Text>
            </Pressable>
          })}
        </ScrollView>)}
    </View>}
    {!mine && facilityFilter && <View style={styles.facilityFilter}>
      <Text style={[styles.title, styles.grow]}>{facilityFilter.name}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Tesis filtresini temizle" onPress={clearFacilityFilter} style={styles.filterClose}>
        <Feather name="x" size={19} color={color.action} aria-hidden />
      </Pressable>
    </View>}
    {sharedId && upcomingItems.length === 0 && <EmptyState icon="users" title="Bu maç artık açık değil" />}
    {!sharedId && upcomingItems.length === 0 && past.length === 0 && endedRequests.length === 0 && <EmptyState icon="users" title={emptyLabel}
      description={mine ? 'Açtığın, katıldığın ve katılmak istediğin maçlar burada toplanır.'
        : 'Rezervasyonun varsa oyuncu arayarak kendi maçını açabilirsin.'}>
      {activeSport || activeDay ? <Button label="Filtreleri temizle" secondary onPress={clearFilters} />
        : facilityFilter ? <Button label="Tüm açık maçlar" secondary onPress={clearFacilityFilter} />
          : mine ? <Button label="Açık maçlara bak" secondary onPress={() => switchSection('Açık maçlar')} /> : null}
    </EmptyState>}
    {upcomingItems.slice(0, limit).map((item, index, shown) => {
      // In Açık maçlar a heading marks each new hour, so a busy evening reads as a timetable, not a wall of cards.
      const slot = `${dayLabel(item.starts_at)} · ${timeLabel(item.starts_at)}`
      const heading = explore && (index === 0 || slot !== `${dayLabel(shown[index - 1]!.starts_at)} · ${timeLabel(shown[index - 1]!.starts_at)}`)
      return <Fragment key={item.id}>
        {heading && <Text accessibilityRole="header" style={styles.hourHeading}>{slot}</Text>}
        <MatchCard item={item} request={myRequests.get(item.id)}
          waiting={waiting.get(item.id) ?? 0} unread={unreadByListing.get(item.id) ?? 0} sport={sportLabel(item)}
          now={now} balance={balance} busy={busy} clash={taken.has(item.starts_at)} open={() => openMatch(item.id)} join={() => apply(item)} />
      </Fragment>
    })}
    {upcomingItems.length > limit && <Button label={`Daha fazla maç göster (${upcomingItems.length - limit})`} secondary
      onPress={() => setLimit(current => current + pageSize)} />}
    {endedRequests.length > 0 && <Text accessibilityRole="header" style={styles.historyTitle}>Katılamadığın maçlar</Text>}
    {endedRequests.map(item => <MatchCard key={item.id} item={item} request={myRequests.get(item.id)} waiting={0} unread={0}
      sport={sportLabel(item)} now={now} balance={balance} busy={busy} clash={false} open={() => openMatch(item.id)} join={() => apply(item)} />)}
    {past.length > 0 && <Text accessibilityRole="header" style={styles.historyTitle}>Geçmiş maçlar</Text>}
    {past.map(item => <MatchCard key={item.id} item={item} request={myRequests.get(item.id)} waiting={0} unread={0}
      sport={sportLabel(item)} now={now} balance={balance} busy={busy} clash={taken.has(item.starts_at)} open={() => openMatch(item.id)} join={() => apply(item)} />)}
  </View>
}

function MatchCard({ item, request, waiting, unread, sport, now, balance, busy, clash, open, join }: {
  item: Listing; request?: Application; waiting: number; unread: number; sport?: string
  now: number; balance: number; busy: boolean
  // The student already has a booking or a match at this hour.
  clash: boolean
  open: () => void; join: () => void
}) {
  const live = isOpen(item, now)
  const remaining = Math.max(0, item.capacity - item.filled)
  const canJoin = live && !item.mine && !request && remaining > 0
  const status = statusFor(item, request, waiting, now)
  const highlight = request?.status === 'accepted' || (item.mine && waiting > 0)
  return <View style={[styles.card, !live && styles.cardPast]}>
    <Pressable accessibilityRole="button" accessibilityLabel={`${item.facility_name}, ${schedule(item.starts_at)}, ${status}`}
      accessibilityHint="Maç ayrıntılarını açar" onPress={open} style={({ pressed }) => [styles.cardMain, pressed && styles.pressed]}>
      <View style={styles.cardHead}>
        <View style={styles.grow}>
          <Text style={styles.title}>{item.facility_name}</Text>
          <Text style={styles.muted}>{[sport, schedule(item.starts_at)].filter(Boolean).join(' · ')}</Text>
        </View>
        <Text style={[styles.status, highlight && styles.statusStrong, !live && styles.statusPast]}>{status}</Text>
      </View>
      {live && item.capacity <= 12 && <Seats owner={item.owner_name} filled={item.filled} capacity={item.capacity} />}
      <Text numberOfLines={1} style={styles.body}>{item.description}</Text>
    </Pressable>
    {/* Price and the join button share one row, so a card is a few lines tall even on a busy campus. */}
    <View style={styles.cardFoot}>
      <Pressable accessible={false} focusable={false} onPress={open} style={styles.cardMeta}>
        <Text style={styles.amount}>{money(request?.price ?? item.price)} <Text style={styles.muted}>/ kişi</Text></Text>
        {!item.mine && <Text numberOfLines={1} style={styles.muted}>{item.owner_name}</Text>}
        {unread > 0 && <Text style={styles.unread}>{unread} yeni mesaj</Text>}
      </Pressable>
      {canJoin && clash && <View style={styles.cardNote}>
        <Feather name="clock" size={15} color={color.muted} aria-hidden />
        <Text style={styles.muted}>Bu saatte doluyum</Text>
      </View>}
      {canJoin && !clash && balance < item.price && <Text style={styles.muted}>Bakiyen yetmiyor</Text>}
      {canJoin && !clash && balance >= item.price && <Button label={joinLabel(item)} disabled={busy} onPress={join} />}
    </View>
  </View>
}

/** Everything about one match in one place: who is coming, joining, the owner's decisions and the messages. */
export function MatchSheet({ listing, applications, facilities, client, inbox, demoMode, balance, busy, now, clash, close, apply, withdraw, decide, openMap, openWallet }: {
  listing?: Listing
  applications: Application[]
  facilities: Facility[]
  client: SupabaseClient
  inbox: Inbox
  demoMode: boolean
  balance: number
  busy: boolean
  now: number
  // The student already has a booking or a match at this hour.
  clash: boolean
  close: () => void
  apply: (listing: Listing) => void
  withdraw: (application: Application, listing: Listing) => void
  decide: (id: string, accepted: boolean) => void
  openMap: (facilityId: string) => void
  openWallet: () => void
}) {
  const [conversation, setConversation] = useState<string>()
  const calendar = useSlotCalendar('team')
  if (!listing) return <BottomSheet title="Maç" close={close}>
    <EmptyState icon="users" title="Bu maç artık açık değil" />
  </BottomSheet>

  const live = isOpen(listing, now)
  const request = applications.find(item => item.mine && item.listing === listing.id)
  const players = applications.filter(item => !item.mine && item.listing === listing.id)
    .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'))
  const remaining = Math.max(0, listing.capacity - listing.filled)
  const { mapKey, label: sport } = sportOf(facilities, listing)
  const unread = (id: string) => inbox.items.find(item => item.application === id)?.unread ?? 0
  const canJoin = live && !listing.mine && !request && remaining > 0 && !clash
  const inMatch = request?.status === 'accepted'
  const title = listing.facility_name

  if (conversation) return <BottomSheet title={title} meta={schedule(listing.starts_at)} close={close}>
    <TeamConversation key={conversation} client={client} application={conversation}
      close={() => setConversation(undefined)} onRead={inbox.refresh} />
  </BottomSheet>

  const footer = canJoin ? <View style={styles.footer}>
    <View style={styles.grow}>
      <Text style={styles.footerPrice}>{money(listing.price)} <Text style={styles.footerMuted}>/ kişi</Text></Text>
      <Text style={styles.footerMuted}>{balance < listing.price ? 'Test bakiyen yetmiyor' : listing.approval ? 'Maç sahibi onaylar' : 'Hemen katılırsın'}</Text>
    </View>
    {balance < listing.price
      ? <Pressable accessibilityRole="button" onPress={openWallet} style={({ pressed }) => [styles.footerButton, pressed && styles.pressed]}>
        <Text style={styles.footerButtonText}>Cüzdanı aç</Text>
      </Pressable>
      : <Pressable accessibilityRole="button" disabled={busy} onPress={() => apply(listing)}
        style={({ pressed }) => [styles.footerButton, busy && styles.disabled, pressed && styles.pressed]}>
        <Text style={styles.footerButtonText}>{joinLabel(listing)}</Text>
      </Pressable>}
  </View> : undefined

  return <BottomSheet title={title} meta={[sport, schedule(listing.starts_at)].filter(Boolean).join(' · ')}
    label={`${title} maçı`} close={close} busy={busy} footer={footer}>
    <View style={[styles.statusBox, (inMatch || (listing.mine && players.some(item => item.status === 'pending'))) && styles.statusBoxStrong]}>
      <Text style={styles.statusBoxText}>{statusFor(listing, request, players.filter(item => item.status === 'pending').length, now)}</Text>
      <Text style={styles.muted}>{listing.mine ? 'Bu maçı sen açtın.'
        : request?.status === 'pending' ? 'Maç sahibi isteğini onaylayınca maçtasın. Onaylanmazsa ücretin iade edilir.'
          : inMatch ? 'Ücretin maç başlayınca maç sahibine geçer.'
            : clash && live ? 'Bu saatte başka maçın ya da rezervasyonun var; aynı saatte iki yerde olamazsın.'
              : listing.approval ? 'Maç sahibi katılmak isteyenleri kendisi onaylıyor.' : 'Boş yer varsa hemen katılırsın.'}</Text>
    </View>
    <Text style={styles.body}>{listing.description}</Text>
    <View style={styles.detailRow}>
      <Seats owner={listing.owner_name} filled={listing.filled} capacity={listing.capacity} />
      <Text style={styles.muted}>{listing.mine ? 'Sen' : listing.owner_name} · {listing.filled}/{listing.capacity} oyuncu</Text>
    </View>
    <View style={styles.tools}>
      {mapKey && <Tool icon="map-pin" label="Konum" action={() => openMap(mapKey)} />}
      {live && (!demoMode || !listing.mine) && <ShareTool id={listing.id} />}
      {live && (inMatch || listing.mine) && <Tool icon="calendar" label="Takvime ekle" disabled={!!calendar.pending}
        action={() => void calendar.exportSlot(listing, !!mapKey)} />}
    </View>
    <CalendarFeedback id={listing.id} feedback={calendar.feedback} />
    {request && live && (request.status === 'pending' || request.status === 'accepted') && <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>Maç sahibiyle</Text>
      <PersonRow name={listing.owner_name} note={unread(request.id) ? `${unread(request.id)} yeni mesaj` : 'Buluşma yerini ve saatini konuşun'}>
        <Button label="Yaz" secondary onPress={() => setConversation(request.id)} />
      </PersonRow>
      {request.status === 'pending' && <Button label="İsteği geri çek" secondary disabled={busy} onPress={() => withdraw(request, listing)} />}
    </View>}
    {listing.mine && <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>Oyuncular</Text>
      {players.length === 0 && <Text style={styles.muted}>Henüz katılan yok. Maçı paylaşarak daha çok kişiye ulaşabilirsin.</Text>}
      {players.map(player => <PersonRow key={player.id} name={player.student_name}
        note={[playerLabels[player.status], unread(player.id) ? `${unread(player.id)} yeni mesaj` : ''].filter(Boolean).join(' · ')}>
        {live && player.status === 'pending' && <>
          <Button label="Kabul et" disabled={busy || remaining === 0} onPress={() => decide(player.id, true)} />
          <Button label="Reddet" secondary disabled={busy} onPress={() => decide(player.id, false)} />
        </>}
        {live && (player.status === 'pending' || player.status === 'accepted') &&
          <Button label="Yaz" secondary onPress={() => setConversation(player.id)} />}
      </PersonRow>)}
    </View>}
  </BottomSheet>
}

function PersonRow({ name, note, children }: { name: string; note: string; children?: ReactNode }) {
  return <View style={styles.person}>
    <View style={[styles.seat, styles.ownerSeat]}><Text style={styles.ownerInitials}>{initials(name)}</Text></View>
    <View style={styles.grow}>
      <Text style={styles.personName}>{name}</Text>
      {!!note && <Text style={styles.muted}>{note}</Text>}
    </View>
    <View style={styles.personActions}>{children}</View>
  </View>
}

function Tool({ icon, label, action, disabled }: { icon: Icon; label: string; action: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={action}
    style={({ pressed }) => [styles.tool, disabled && styles.disabled, pressed && styles.pressed]}>
    <Feather name={icon} size={17} color={color.action} aria-hidden />
    <Text style={styles.toolText}>{label}</Text>
  </Pressable>
}

function ShareTool({ id }: { id: string }) {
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
    <Tool icon="share-2" label="Paylaş" action={() => void share()} />
    {status === 'copied' && <Text style={styles.shareFeedback} role="status" accessibilityLiveRegion="polite">Bağlantı kopyalandı.</Text>}
    {status === 'error' && <Text style={[styles.shareFeedback, styles.error]} role="alert">Bağlantı paylaşılamadı. Tekrar dene.</Text>}
    {typeof status === 'object' && <View style={styles.shareFeedback}>
      <Text style={styles.muted} role="status" accessibilityLiveRegion="polite">Bağlantıyı seçip kopyala.</Text>
      <TextInput accessibilityLabel="Maç bağlantısı" editable={false} selectTextOnFocus value={status.url} style={styles.shareLink} />
    </View>}
  </>
}

/**
 * Finding players for one of the student's bookings, over whatever screen they are on: pick the booking
 * if there are several, fill in the form, and see the match go live without leaving.
 */
export function FindPlayersSheet({ composer, setComposer, eligible, searching, busy, error, publish, bookHour, showMatch }: {
  composer: Exclude<ComposerState, null>
  setComposer: (state: ComposerState) => void
  eligible: Reservation[]
  // Upcoming bookings that already have a match looking for players.
  searching: Reservation[]
  busy: boolean
  // A failed publish, shown in the form.
  error: string
  publish: (payload: Operations['create_listing']) => Promise<boolean>
  // Opens hour booking when there is no booking to find players for yet.
  bookHour: () => void
  // Opens the match of one of the student's bookings.
  showMatch: (reservationId: string) => void
}) {
  const [published, setPublished] = useState<string>()
  const close = () => setComposer(null)
  if (published) return <BottomSheet title="Maçın yayında" close={close}>
    <View style={[styles.statusBox, styles.statusBoxStrong]} role="status">
      <Text style={styles.statusBoxText}>Oyuncular artık maçını Açık maçlar'da görebilir.</Text>
      <Text style={styles.muted}>Katılan olunca maçın sayfasında görürsün; oradan mesaj yazabilir, bağlantıyı arkadaşlarına gönderebilirsin.</Text>
    </View>
    <View style={styles.actions}>
      <Button label="Maçı gör" onPress={() => { close(); showMatch(published) }} />
      <Button label="Tamam" secondary onPress={close} />
    </View>
  </BottomSheet>

  if (composer === 'picker') return <BottomSheet title="Oyuncu bul" meta={eligible.length > 1 ? 'Hangi rezervasyonun için?' : undefined} close={close}>
    {eligible.length === 0 && searching.length > 0 ? <View style={styles.stack}>
      <View style={styles.statusBox}>
        <Text style={styles.statusBoxText}>{searching.length === 1 ? 'Rezervasyonun için zaten oyuncu arıyorsun' : 'Rezervasyonların için zaten oyuncu arıyorsun'}</Text>
        <Text style={styles.muted}>Katılanları ve mesajları maçın sayfasında görürsün. Yeni bir maç için başka bir saat ayırtabilirsin.</Text>
      </View>
      <View style={styles.pickerList}>
        {searching.map(reservation => <Pressable key={reservation.id} accessibilityRole="button"
          accessibilityLabel={`${reservation.facility_name}, ${schedule(reservation.starts_at)}, maçı gör`}
          onPress={() => { close(); showMatch(reservation.id) }} style={({ pressed }) => [styles.pickerRow, pressed && styles.pressed]}>
          <View style={styles.grow}>
            <Text style={styles.title}>{reservation.facility_name}</Text>
            <Text style={styles.muted}>{schedule(reservation.starts_at)} · Oyuncu arıyorsun</Text>
          </View>
          <Text style={styles.textLinkLabel}>Maçı gör</Text>
        </Pressable>)}
      </View>
      <Button label="Başka saat ayırt" secondary onPress={() => { close(); bookHour() }} />
    </View> : eligible.length === 0 ? <EmptyState icon="calendar" title="Önce bir saat ayırt"
      description="Oyuncu aramak için yaklaşan bir rezervasyonun olmalı. Saati ayırttıktan sonra buradan devam edebilirsin.">
      <Button label="Saat ayırt" onPress={() => { close(); bookHour() }} />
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
  </BottomSheet>

  return <ListingComposer key={composer.id} reservation={composer} busy={busy} error={error} close={close}
    back={eligible.length > 1 ? () => setComposer('picker') : undefined}
    publish={async payload => {
      const ok = await publish(payload)
      if (ok) setPublished(composer.id)
      return ok
    }} />
}

const pageSize = 20
const noteChoices = ['Her seviyeye açık', 'Keyif maçı', 'Rekabetçi', 'Top bende', 'Kaleci lazım', 'Krampon gerekmez']
type PriceMode = 'equal' | 'court'

/**
 * The form for finding players, kept to choices instead of typing: how many, how the court fee is shared
 * (with the amounts each side pays spelled out), a note from ready phrases, and who may join.
 */
function ListingComposer({ reservation, busy, error, close, back, publish }: {
  reservation: Reservation
  busy: boolean
  error: string
  close: () => void
  back?: () => void
  publish: (payload: Operations['create_listing']) => Promise<boolean>
}) {
  const [count, setCount] = useState(1)
  const [priceMode, setPriceMode] = useState<PriceMode>('equal')
  const [notes, setNotes] = useState<string[]>([noteChoices[0]!])
  const [extra, setExtra] = useState('')
  const [approval, setApproval] = useState(false)
  const maxPrice = maxListingPrice(reservation.price, count)
  // Equal: everyone on the pitch, the owner included, pays the same court share; players add the service fee.
  const equal = Math.min(maxPrice, Math.ceil(reservation.price / (count + 1) / 100) * 100 + listingServiceFee)
  const price = priceMode === 'equal' ? equal : maxPrice
  const returned = Math.max(0, (price - listingServiceFee) * count)
  const ownShare = Math.max(0, reservation.price - returned)
  const description = [notes.join(' · '), extra.trim()].filter(Boolean).join('. ').slice(0, 300)

  function toggleNote(note: string) {
    setNotes(current => current.includes(note) ? current.filter(item => item !== note) : [...current, note])
  }

  const footer = <View style={styles.footer}>
    <View style={styles.grow}>
      <Text style={styles.footerPrice}>{money(price)} <Text style={styles.footerMuted}>/ oyuncu</Text></Text>
      <Text style={styles.footerMuted}>{count} oyuncu · {approval ? 'sen onaylarsın' : 'hemen katılırlar'}</Text>
    </View>
    <Pressable accessibilityRole="button" disabled={busy || !description}
      onPress={() => void publish({ id: reservation.id, capacity: count, price, description, approval })}
      style={({ pressed }) => [styles.footerButton, (busy || !description) && styles.disabled, pressed && styles.pressed]}>
      <Text style={styles.footerButtonText}>{busy ? 'Yayımlanıyor…' : 'Maçı yayımla'}</Text>
    </Pressable>
  </View>

  return <BottomSheet title="Oyuncu bul" meta={`${reservation.facility_name} · ${schedule(reservation.starts_at)}`}
    close={close} busy={busy} footer={footer}>
    {error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {back && <Pressable accessibilityRole="button" onPress={back} style={({ pressed }) => [styles.textLink, pressed && styles.pressed]}>
      <Feather name="arrow-left" size={18} color={color.action} aria-hidden />
      <Text style={styles.textLinkLabel}>Başka rezervasyon seç</Text>
    </Pressable>}

    <View style={styles.formBlock}>
      <Text accessibilityRole="header" style={styles.formLabel}>Kaç oyuncu arıyorsun?</Text>
      <View style={styles.stepperRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Bir oyuncu azalt" disabled={count <= 1}
          onPress={() => setCount(value => Math.max(1, value - 1))}
          style={({ pressed }) => [styles.stepButton, count <= 1 && styles.disabled, pressed && styles.pressed]}>
          <Feather name="minus" size={22} color={color.ink} aria-hidden />
        </Pressable>
        <Text accessibilityRole="text" accessibilityLiveRegion="polite" aria-label={`${count} oyuncu`} style={styles.stepValue}>{count}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Bir oyuncu ekle" disabled={count >= 30}
          onPress={() => setCount(value => Math.min(30, value + 1))}
          style={({ pressed }) => [styles.stepButton, count >= 30 && styles.disabled, pressed && styles.pressed]}>
          <Feather name="plus" size={22} color={color.ink} aria-hidden />
        </Pressable>
      </View>
      {count <= 12 && <Seats owner="Sen" filled={0} capacity={count} />}
    </View>

    <View style={styles.formBlock}>
      <Text accessibilityRole="header" style={styles.formLabel}>Saha ücreti nasıl paylaşılsın?</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Ücret paylaşımı" style={styles.options}>
        <Option title="Eşit paylaşalım" detail={`Herkes saha ücretinden eşit pay öder. Oyuncu başı ${money(equal)}.`}
          selected={priceMode === 'equal'} choose={() => setPriceMode('equal')} />
        <Option title="Sahayı oyuncular karşılasın" detail={`Sen saha ücreti ödemezsin. Oyuncu başı ${money(maxPrice)}.`}
          selected={priceMode === 'court'} choose={() => setPriceMode('court')} />
      </View>
      <View style={styles.receipt}>
        <ReceiptRow label="Saha ücreti" value={money(reservation.price)} />
        <ReceiptRow label={`${count} oyuncudan sana döner`} value={money(returned)} />
        <ReceiptRow label="Senin payın" value={money(ownShare)} strong />
        <Text style={styles.muted}>Her oyuncunun ücretine 5 TL test hizmet bedeli dahil. Ücretler maç başlayınca aktarılır.</Text>
      </View>
    </View>

    <View style={styles.formBlock}>
      <Text accessibilityRole="header" style={styles.formLabel}>Maçı anlat</Text>
      <View accessibilityRole="group" accessibilityLabel="Hazır notlar" style={styles.chips}>
        {noteChoices.map(note => {
          const chosen = notes.includes(note)
          return <Pressable key={note} accessibilityRole="checkbox" aria-checked={chosen} onPress={() => toggleNote(note)}
            style={({ pressed }) => [styles.chip, chosen && styles.chipActive, pressed && styles.pressed]}>
            {chosen && <Feather name="check" size={15} color={color.surface} aria-hidden />}
            <Text style={[styles.chipLabel, chosen && styles.chipLabelActive]}>{note}</Text>
          </Pressable>
        })}
      </View>
      <Field label="Eklemek istediğin (isteğe bağlı)" value={extra} change={setExtra} multiline maxLength={200} />
      {!description && <Text style={styles.muted}>En az bir not seç ya da kısaca yaz.</Text>}
    </View>

    <View style={styles.formBlock}>
      <Text accessibilityRole="header" style={styles.formLabel}>Kimler katılabilir?</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Katılım" style={styles.options}>
        <Option title="Herkes hemen katılsın" detail="Boş yer oldukça katılan doğrudan maça girer."
          selected={!approval} choose={() => setApproval(false)} />
        <Option title="Ben onaylayayım" detail="Katılmak isteyenler senin onayını bekler."
          selected={approval} choose={() => setApproval(true)} />
      </View>
    </View>
  </BottomSheet>
}

function Option({ title, detail, selected, choose }: { title: string; detail: string; selected: boolean; choose: () => void }) {
  return <Pressable accessibilityRole="radio" aria-checked={selected} onPress={choose}
    style={({ pressed }) => [styles.option, selected && styles.optionActive, pressed && styles.pressed]}>
    <View style={[styles.radio, selected && styles.radioActive]} aria-hidden>{selected && <View style={styles.radioDot} />}</View>
    <View style={styles.grow}>
      <Text style={styles.personName}>{title}</Text>
      <Text style={styles.muted}>{detail}</Text>
    </View>
  </Pressable>
}

function ReceiptRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <View style={styles.receiptRow}>
    <Text style={[styles.body, strong && styles.personName]}>{label}</Text>
    <Text style={[styles.amount, !strong && styles.receiptValue]}>{value}</Text>
  </View>
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  title: { color: color.ink, fontSize: 17, fontWeight: '800' },
  muted: { color: color.muted, fontSize: 13, lineHeight: 19 },
  body: { color: color.body, fontSize: 15, lineHeight: 21 },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  pressed: { opacity: 0.75, transform: [{ scale: .985 }] },
  disabled: { opacity: .5 },
  subheader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  textLink: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 8 },
  textLinkLabel: { color: color.action, fontSize: 15, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterRows: { gap: 8, marginHorizontal: -16 },
  chipRow: { gap: 8, paddingHorizontal: 16 },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 20,
    borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, userSelect: 'none' },
  chipActive: { backgroundColor: color.action, borderColor: color.action },
  chipLabel: { color: color.ink, fontSize: 14, fontWeight: '700' },
  chipLabelActive: { color: color.surface },
  facilityFilter: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: color.line, paddingLeft: 12, borderRadius: 10, backgroundColor: color.tint },
  filterClose: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  hourHeading: { color: color.muted, fontSize: 14, fontWeight: '800', marginTop: 4 },
  historyTitle: { color: color.muted, fontFamily: displayFont, fontSize: 22, marginTop: 6 },
  card: { borderRadius: 14, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, overflow: 'hidden' },
  cardPast: { backgroundColor: color.paper },
  cardMain: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 8, gap: 8 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingBottom: 12, minHeight: 44 },
  cardNote: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  status: { color: color.action, backgroundColor: color.tint, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, fontSize: 13, fontWeight: '800', overflow: 'hidden' },
  statusStrong: { backgroundColor: color.accent, color: color.ink },
  statusPast: { backgroundColor: color.booked, color: color.muted },
  cardMeta: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
  amount: { color: color.ink, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unread: { color: color.ink, backgroundColor: color.accent, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, fontSize: 13, fontWeight: '800', overflow: 'hidden' },
  seats: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  seat: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  ownerSeat: { backgroundColor: color.forest },
  ownerInitials: { color: color.accent, fontSize: 13, fontWeight: '800' },
  filledSeat: { backgroundColor: color.action },
  openSeat: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.field },
  statusBox: { gap: 3, padding: 12, borderRadius: 12, backgroundColor: color.tint },
  statusBoxStrong: { backgroundColor: color.accent },
  statusBoxText: { color: color.ink, fontSize: 17, fontWeight: '800' },
  detailRow: { gap: 6 },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tool: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14, borderRadius: 24,
    backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, userSelect: 'none' },
  toolText: { color: color.ink, fontSize: 14, fontWeight: '700' },
  shareFeedback: { flexBasis: '100%', color: color.action, fontSize: 13, gap: 6 },
  shareLink: { color: color.ink, borderWidth: 1, borderColor: color.line, borderRadius: 8, paddingHorizontal: 9, minHeight: 44, fontSize: 16 },
  section: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: color.line },
  sectionTitle: { color: color.ink, fontFamily: displayFont, fontSize: 22 },
  person: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, paddingVertical: 4 },
  personName: { color: color.ink, fontSize: 15, fontWeight: '800' },
  personActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: color.forest },
  footerPrice: { color: color.surface, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  footerMuted: { color: color.onDark, fontSize: 13 },
  footerButton: { minHeight: 52, minWidth: 120, borderRadius: 26, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: color.accent, userSelect: 'none' },
  footerButtonText: { color: color.ink, fontSize: 16, fontWeight: '800' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pickerList: { borderTopWidth: 1, borderColor: color.line },
  pickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 64, paddingVertical: 11, borderBottomWidth: 1, borderColor: color.line },
  formBlock: { gap: 10, paddingTop: 4 },
  formLabel: { color: color.ink, fontFamily: displayFont, fontSize: 22 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  stepButton: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surface,
    borderWidth: 1, borderColor: color.line, userSelect: 'none' },
  stepValue: { minWidth: 44, textAlign: 'center', color: color.ink, fontSize: 32, fontWeight: '800', fontVariant: ['tabular-nums'] },
  options: { gap: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, padding: 12, borderRadius: 12, borderWidth: 1,
    borderColor: color.line, backgroundColor: color.surface, userSelect: 'none' },
  optionActive: { borderColor: color.action, borderWidth: 2, backgroundColor: color.tint },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.field, alignItems: 'center', justifyContent: 'center' },
  radioActive: { borderColor: color.action },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.action },
  receipt: { gap: 6, padding: 12, borderRadius: 12, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  receiptRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  receiptValue: { fontSize: 15, fontWeight: '700' },
  error: { color: color.danger, fontSize: 14, lineHeight: 20 },
})
