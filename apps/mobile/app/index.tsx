import { ActivityIndicator, AppState, BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Feather from '@expo/vector-icons/Feather'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { money, studentMessages, type Reservation } from '@zemin/pilot'
import { usePilot } from '@zemin/pilot/react'
import { BookingDock, FacilityBooking, useBookingSelection } from '../components/facility-booking'
import { SlotAlertPanel } from '../components/slot-alert-panel'
import { useSlotAlerts } from '../components/use-slot-alerts'
import { changeSlotPush, slotPushAvailable } from '../components/slot-push'
import { useTeamInbox } from '../components/use-team-inbox'
import { MyRequests, MySummary } from '../components/my-summary'
import { CampusNetwork, FindPlayersSheet, MatchSheet, busyHours, requestLabels, schedule, type ComposerState, type NetworkSection } from '../components/campus-network'
import { BottomSheet } from '../components/bottom-sheet'
import { BookedNotice, Reservations } from '../components/reservations'
import { Wallet } from '../components/wallet'
import { NextMatch } from '../components/next-match'
import { Offers } from '../components/offers'
import { listenForOfferReminder } from '../components/offer-reminders'
import { useSavedOffers } from '../components/use-saved-offers'
import { useOfferReminders } from '../components/use-offer-reminders'
import { useCampusOffers } from '../components/use-campus-offers'
import { RefreshableScroll } from '../components/refreshable-scroll'
import { ProfileEntry, StudentProfile } from '../components/student-profile'
import { StudentSignIn } from '../components/student-sign-in'
import { useTabKeyboard } from '../components/tab-keyboard'
import { Button, Card, SectionTabs } from '../components/student-controls'
import { ConfirmationDialog, UnsavedProfileDialog } from '../components/student-dialogs'
import { StudentTabBar, type StudentTab } from '../components/student-tab-bar'
import { useAccountOverlay } from '../components/use-account-overlay'
import { useBookingFlow } from '../components/use-booking-flow'
import { useProfileName } from '../components/use-profile-name'
import { CampusEntry } from '../components/campus-entry'
import { usePushedSlotAlert } from '../components/use-pushed-slot-alert'
import { useOfferScroll } from '../components/use-offer-scroll'
import { client, createStudentRequestId, demoMode } from '../components/mobile-supabase'
import { demoCode, demoEmail } from '../components/demo-client'
import { useCampusBookingLinks } from '../campus/campus-links'
import { color, displayFont } from '../components/theme'

const CampusExplorer = lazy(() => import('../campus/campus-explorer'))

export default function StudentApp() {
  const { width } = useWindowDimensions()
  const { facility: requestedFacility, ilan } = useLocalSearchParams<{ facility?: string; ilan?: string | string[] }>()
  const requestedListing = Array.isArray(ilan) ? ilan[0] : ilan
  const { member, email, data, error, busy, authenticate, refresh, act, signOut, dismissError } = usePilot(client, createStudentRequestId, studentMessages)
  const [tab, setTab] = useState<StudentTab>('Keşfet')
  // Benim holds the student's bookings and their wallet side by side.
  const [mySection, setMySection] = useState<'Rezervasyonlar' | 'İsteklerim' | 'Cüzdan'>('Rezervasyonlar')
  // Booking happens in a sheet over the map, so the student never leaves the place they started from.
  // 'facility': opened from one facility; 'any': opened without one and shows the facility picker.
  const [bookingSheet, setBookingSheet] = useState<'facility' | 'any' | null>(null)
  // The hour just booked in the sheet, so it can offer the next steps right there.
  const [justBooked, setJustBooked] = useState<string>()
  const sheetScroll = useRef<ComponentRef<typeof ScrollView>>(null)
  // Maçlar's "Oyuncu bul" sits above the tab bar, within thumb reach, instead of in the top corner.
  const [networkCreate, setNetworkCreate] = useState<() => void>()
  const reportNetworkCreate = useCallback((create: (() => void) | undefined) => setNetworkCreate(() => create), [])
  const [listingMapOpen, setListingMapOpen] = useState(false)
  const mapFromListing = listingMapOpen && tab === 'Keşfet'
  const contentTab = mapFromListing ? 'Maçlar' : tab
  const showNetworkCreate = contentTab === 'Maçlar' && !mapFromListing && !!networkCreate
  const closeSharedListing = useCallback(() => {
    setListingMapOpen(false)
    if (requestedListing) router.setParams({ ilan: undefined })
  }, [requestedListing])
  const navigationKeys = useTabKeyboard(tab)
  const slotAlerts = useSlotAlerts(client, data?.profile.role === 'student' ? member ?? null : null)
  const [alertFocus, setAlertFocus] = useState<{ id: string }>()
  const [bookingNotice, setBookingNotice] = useState('')
  const teamInbox = useTeamInbox(client, data?.profile.role === 'student' ? member ?? null : null, tab === 'Maçlar')
  const {
    profileOpen, walletOpen, accountOpen, walletBack, profileExit, openProfile: showProfile, closeProfile, hideProfile,
    openWallet, closeWallet, updateProfileDirty, guardProfileExit, stayOnProfile, leaveProfile, resetAccount,
  } = useAccountOverlay()
  const { profileName, saveProfile, clearProfileName } = useProfileName({ client, member, data, refresh })
  const [mapFocus, setMapFocus] = useState<{ facilityId: string } | { partnerId: string; campaignId?: string }>()
  const offerFeed = useCampusOffers(client)
  const { links: campusBookingLinks, reload: reloadBookingLinks } = useCampusBookingLinks(client)
  const savedOffers = useSavedOffers(client, member)
  const reminders = useOfferReminders(member, savedOffers.ready ? savedOffers.ids : undefined,
    offerFeed.status === 'ready' ? offerFeed.offers : undefined)
  const [notificationTarget, setNotificationTarget] = useState<{ owner: string; offerId: string }>()
  const [offerSelection, setOfferSelection] = useState<{ id?: string; saved?: boolean; version: number }>()
  const [offersVisited, setOffersVisited] = useState(false)
  const offersVisible = tab === 'Fırsatlar' && !accountOpen
  const [signInTarget, setSignInTarget] = useState<StudentTab | null>(null)
  const { offerScroll, onOfferScroll } = useOfferScroll(offersVisible, offerSelection?.version, signInTarget)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const [networkFacility, setNetworkFacility] = useState<string>()
  const [networkSection, setNetworkSection] = useState<NetworkSection>('Açık maçlar')
  // Finding players opens over the current screen, wherever the student started it.
  const [composer, setComposer] = useState<ComposerState>(null)
  // The match whose details are open over Maçlar.
  const [matchId, setMatchId] = useState<string>()
  const refreshOffers = useCallback(() => Promise.all([offerFeed.reload(), savedOffers.reload()]), [offerFeed.reload, savedOffers.reload])
  const refreshStudentPage = useCallback(() => Promise.all([
    refresh(),
    tab === 'Maçlar' ? teamInbox.refresh() : undefined,
  ]), [refresh, tab, slotAlerts.refresh, teamInbox.refresh])
  const now = Date.now()
  const booking = useBookingSelection(data?.facilities ?? [], data?.slots ?? [], now)
  const resetBooking = booking.reset
  const {
    confirmation, setConfirmation, confirm, chooseAlternative, reloadAlternatives,
    reviewApplication, reviewWithdrawal, reviewDecision, reviewReservation, reviewCancellation,
  } = useBookingFlow({
    act, refresh, data, refreshSlotAlerts: slotAlerts.refresh,
    clearSlot: booking.clearSlot, selectExactSlot: booking.selectExactSlot,
    focusSlot: id => setAlertFocus(id ? { id } : undefined), onReserved: slot => {
      setJustBooked(`${slot.facility}|${slot.starts_at}`)
      requestAnimationFrame(() => sheetScroll.current?.scrollTo({ y: 0, animated: false }))
    },
  })
  const bookingRequest = useRef<string | null>(null)
  const [bookingUnavailable, setBookingUnavailable] = useState(false)
  const studentReady = data?.profile.role === 'student'

  useEffect(() => {
    if (!requestedListing || !studentReady) return
    setListingMapOpen(false)
    setNetworkFacility(undefined)
    setNetworkSection('Açık maçlar')
    setComposer(null)
    setConfirmation(null)
    setTab('Maçlar')
    scroll.current?.scrollTo({ y: 0, animated: false })
  }, [requestedListing, studentReady])

  useEffect(() => {
    if (!requestedFacility) bookingRequest.current = null
    else if (!requestedListing && data?.profile.role === 'student' && bookingRequest.current !== requestedFacility) {
      bookingRequest.current = requestedFacility
      setListingMapOpen(false)
      if (data.facilities.some(facility => facility.id === requestedFacility)) {
        booking.selectFacility(requestedFacility)
        setBookingUnavailable(false)
      } else setBookingUnavailable(true)
      setJustBooked(undefined)
      setBookingSheet('facility')
      setTab('Keşfet')
      router.setParams({ facility: undefined })
    }
  }, [requestedFacility, requestedListing, data, booking.selectFacility])

  useEffect(() => {
    if (!member) {
      resetAccount()
      setNetworkFacility(undefined)
      setListingMapOpen(false)
      clearProfileName()
      setConfirmation(null)
      setComposer(null)
      setNetworkSection('Açık maçlar')
      setTab(current => current === 'Fırsatlar' ? current : 'Keşfet')
      setMapFocus(undefined)
      setBookingUnavailable(false)
      setBookingSheet(null)
      setJustBooked(undefined)
      setBookingNotice('')
      setAlertFocus(undefined)
      resetBooking()
    }
  }, [member, resetBooking, resetAccount, clearProfileName])

  useEffect(() => {
    if (!member || !signInTarget) return
    if (!requestedFacility && !requestedListing) setTab(signInTarget)
    setSignInTarget(null)
  }, [member, signInTarget, requestedFacility, requestedListing])

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void client?.auth.startAutoRefresh()
        void refresh()
      } else void client?.auth.stopAutoRefresh()
    })
    return () => subscription.remove()
  }, [refresh])

  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }) }, [contentTab])
  // An action error belongs to the screen it happened on; do not carry it to the next tab or past a closed sheet.
  useEffect(() => { dismissError() }, [contentTab, dismissError])
  useEffect(() => {
    if (tab === 'Fırsatlar') setOffersVisited(true)
  }, [tab])

  // Android back unwinds one step at a time instead of leaving the app from any tab.
  // The map tab keeps its own handler for panels and the return to a shared listing.
  useEffect(() => {
    if (Platform.OS !== 'android' || accountOpen) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (confirmation) {
        if (!busy) setConfirmation(null)
        return true
      }
      if (tab === 'Keşfet' && bookingSheet) {
        closeBooking()
        return true
      }
      if (composer) {
        setComposer(null)
        return true
      }
      if (contentTab === 'Maçlar' && matchId) {
        setMatchId(undefined)
        return true
      }
      if (tab === 'Maçlar' && networkSection !== 'Açık maçlar') {
        setNetworkSection('Açık maçlar')
        return true
      }
      if (tab !== 'Keşfet') {
        setTab('Keşfet')
        return true
      }
      return false
    })
    return () => subscription.remove()
  }, [accountOpen, confirmation, busy, tab, contentTab, composer, matchId, networkSection, bookingSheet])

  function trackOffer(id: string, event: 'view' | 'map') {
    if (!client || !member) return
    void Promise.resolve(client.rpc('campus_offer_engagement', { offer_id: id, event_type: event })).catch(() => {})
  }

  function openProfile() {
    showProfile()
    setConfirmation(null)
  }

  const showAlertTile = useCallback((tile: ComponentRef<typeof Pressable> | null) => {
    if (!tile || !alertFocus) return
    requestAnimationFrame(() => {
      const inner = sheetScroll.current?.getInnerViewRef()
      if (inner) tile.measureLayout(inner, (_x, top) => sheetScroll.current?.scrollTo({ y: Math.max(0, top - 20), animated: false }))
    })
  }, [alertFocus])

  const openSlotAlert = useCallback(async (id: string) => {
    const latest = await refresh()
    if (!latest || latest.profile.role !== 'student') {
      setBookingNotice('Saatin durumu güncellenemedi. Yenile ve tekrar dene.')
      return
    }
    const selected = latest.slots.find(slot => slot.id === id)
    guardProfileExit(() => {
      closeProfile()
      closeWallet()
      closeSharedListing()
      setJustBooked(undefined)
      setBookingSheet('any')
      setTab('Keşfet')
      setBookingUnavailable(false)
      setAlertFocus(selected ? { id: selected.id } : undefined)
      if (selected) booking.selectExactSlot(selected)
      else resetBooking()
      setBookingNotice(!selected ? 'Bu saat artık rezervasyona açık değil.' : selected.booked
        ? 'Bu saat yeniden dolmuş. Zil simgesiyle tekrar takip edebilirsin.' : '')
      void slotAlerts.markRead(id)
    })
  }, [refresh, guardProfileExit, closeProfile, closeWallet, closeSharedListing, booking.selectExactSlot, resetBooking, slotAlerts.markRead])

  usePushedSlotAlert({ client, member, role: data?.profile.role, openSlotAlert })

  function signOutStudent() {
    return new Promise<boolean>(resolve => {
      guardProfileExit(async () => {
        try {
          if (client && member && slotPushAvailable) await changeSlotPush(client, member, false).catch(() => {})
          resolve(await signOut())
        } catch { resolve(false) }
      }, () => resolve(true))
    })
  }

  function openNetwork(section: NetworkSection, facility?: string) {
    setNetworkFacility(facility)
    setComposer(null)
    setNetworkSection(section)
    openStudentPage('Maçlar')
  }

  function openStudentPage(page: StudentTab) {
    if (client && !member && page !== 'Keşfet' && page !== 'Fırsatlar') {
      setSignInTarget(page)
      return
    }
    closeSharedListing()
    setTab(page)
  }

  function openFacilityMap(facilityId: string) {
    setMapFocus({ facilityId })
    setTab('Keşfet')
  }

  function openListingMap(facilityId: string) {
    setListingMapOpen(true)
    openFacilityMap(facilityId)
  }

  const returnToListing = useCallback(() => {
    setListingMapOpen(false)
    setTab('Maçlar')
  }, [])

  function openOffer(id: string) {
    if (offerFeed.offers.some(offer => offer.id === id)) trackOffer(id, 'view')
    setOfferSelection(previous => ({ id, version: (previous?.version ?? 0) + 1 }))
    openStudentPage('Fırsatlar')
  }

  useEffect(() => listenForOfferReminder((owner, offerId) => setNotificationTarget({ owner, offerId })), [])

  useEffect(() => {
    if (!notificationTarget || member === undefined || (member === notificationTarget.owner && offerFeed.status !== 'ready')) return
    setNotificationTarget(undefined)
    if (member === notificationTarget.owner && offerFeed.offers.some(offer => offer.id === notificationTarget.offerId)) {
      hideProfile()
      closeWallet()
      closeSharedListing()
      setOfferSelection(previous => ({ id: notificationTarget.offerId, version: (previous?.version ?? 0) + 1 }))
      setTab('Fırsatlar')
    }
  }, [notificationTarget, member, offerFeed.status, offerFeed.offers, hideProfile, closeWallet, closeSharedListing])

  function signInForOffer(id?: string, saved?: boolean) {
    setOfferSelection(previous => ({ id, saved, version: (previous?.version ?? 0) + 1 }))
    setSignInTarget('Fırsatlar')
  }

  function openOfferMap(partnerId: string, campaignId?: string) {
    if (campaignId) trackOffer(campaignId, 'map')
    setMapFocus({ partnerId, campaignId })
    setTab('Keşfet')
  }

  // Opens hour booking over the map. With a facility the deep-link effect above selects it once data is
  // loaded (and asks a signed-out student to sign in first); without one the sheet starts at the picker.
  function openBooking(facilityId?: string) {
    setConfirmation(null)
    setBookingNotice('')
    setAlertFocus(undefined)
    if (facilityId) {
      router.setParams({ facility: facilityId, ilan: undefined })
      return
    }
    closeSharedListing()
    setJustBooked(undefined)
    setBookingUnavailable(false)
    setBookingSheet('any')
    setTab('Keşfet')
    if (client && !member) setSignInTarget('Keşfet')
  }

  function closeBooking() {
    setBookingSheet(null)
    setJustBooked(undefined)
    setBookingNotice('')
    setAlertFocus(undefined)
    booking.clearSlot()
  }


  function selectTab(label: StudentTab) {
    guardProfileExit(() => {
      closeWallet()
      closeProfile()
      if (bookingSheet) closeBooking()
      // Coming back to Maçlar from a match's location keeps that match open.
      if (!(label === 'Maçlar' && mapFromListing)) setMatchId(undefined)
      if (label === 'Maçlar' && mapFromListing) returnToListing()
      else if (label === 'Maçlar' && tab !== label) openNetwork('Açık maçlar')
      else openStudentPage(label)
      setConfirmation(null)
      setComposer(null)
    })
  }

  const upcoming = data?.reservations
    .filter(item => item.status === 'confirmed' && Date.parse(item.starts_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)) ?? []
  const history = data?.reservations.filter(item => item.status === 'cancelled' || Date.parse(item.starts_at) <= now) ?? []

  if (client && member === null && (signInTarget || requestedFacility || requestedListing)) {
    return <StudentSignIn busy={busy} error={error} authenticate={authenticate}
      onDemo={demoMode ? () => { void authenticate(demoEmail, demoCode) } : undefined}
      returnLabel={signInTarget === 'Fırsatlar' ? 'Fırsatlara dön' : undefined} onReturnToMap={() => {
      setSignInTarget(null)
      setBookingSheet(null)
      if (requestedFacility || requestedListing) router.setParams({ facility: undefined, ilan: undefined })
      setTab(signInTarget === 'Fırsatlar' ? 'Fırsatlar' : 'Keşfet')
    }} />
  }

  const showStudentNav = !data || data.profile.role === 'student'
  const sheetOpen = studentReady && !!bookingSheet && tab === 'Keşfet' && !accountOpen
  const composerOpen = studentReady && !!composer && !accountOpen
  const matchOpen = studentReady && !!matchId && (contentTab === 'Maçlar' || contentTab === 'Benim') && !mapFromListing && !accountOpen
  const eligible = upcoming.filter(item => !item.listing_id)
  const findPlayers = () => setComposer(eligible.length === 1 ? eligible[0]! : 'picker')
  const bookedReservation = justBooked ? upcoming.find(item => `${item.facility}|${item.starts_at}` === justBooked) : undefined
  const filteredFacility = data?.facilities.find(facility => facility.id === networkFacility)
  const profileButton = member && <ProfileEntry name={profileName} onPress={openProfile} />

  return <SafeAreaView style={styles.screen}>
    {demoMode && <View style={styles.demoStrip}><Text style={styles.demoStripText}>Demo · Örnek veriler</Text></View>}
    <View style={[styles.appContent, accountOpen && styles.hidden]}>
      {showStudentNav && <View role="main" style={[styles.mapPage, tab !== 'Keşfet' && styles.hidden]}>
        <Suspense fallback={<View style={styles.loading}>
          <ActivityIndicator accessibilityLabel="Harita yükleniyor" color={color.action} />
        </View>}>
          <CampusExplorer
            focusRequest={mapFocus}
            active={tab === 'Keşfet' && !accountOpen && !sheetOpen && !composerOpen}
            bookingLinks={campusBookingLinks}
            nextAvailable={data?.profile.role === 'student' ? booking.nextAvailable : undefined}
            offers={offerFeed.offers}
            partners={offerFeed.partners}
            onOpenOffer={openOffer}
            teamUnread={teamInbox.unread}
            onOpenListings={mapFromListing ? returnToListing : () => openNetwork('Açık maçlar')}
            onReturnToListing={mapFromListing ? returnToListing : undefined}
            onOpenFacilityListings={id => openNetwork('Açık maçlar', id)}
            onOpenBooking={openBooking}
            account={profileButton || undefined}
            notice={studentReady && upcoming[0] && !mapFromListing ? <NextMatch reservation={upcoming[0]} now={now}
              mapKey={data?.facilities.find(item => item.id === upcoming[0].facility)?.campus_map_key}
              openMap={openFacilityMap} openDetails={() => setTab('Benim')} /> : undefined}
            onSignIn={client && member === null ? () => setSignInTarget('Keşfet') : undefined}
            signInLabel={demoMode ? 'Demoyu aç' : undefined}
          />
        </Suspense>
        {sheetOpen && data && <BottomSheet title={bookingSheet === 'facility' && booking.facility ? booking.facility.name : 'Saat ayırt'}
          meta={bookingSheet === 'facility' && booking.facility ? `${money(booking.facility.price)} / saat` : undefined}
          close={closeBooking} busy={busy} scrollRef={sheetScroll} onRefresh={() => Promise.all([refresh(), slotAlerts.refresh()])}
          footer={booking.selected && booking.facility ? <BookingDock slot={booking.selected} balance={data.balance}
            busy={busy || !!confirmation} openWallet={openWallet}
            onContinue={() => { if (booking.selected && booking.facility) reviewReservation(booking.selected, booking.facility) }} /> : undefined}>
          {error !== '' && !confirmation && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {bookedReservation && <BookedNotice booked={bookedReservation} busy={busy}
            findPlayers={() => { closeBooking(); setComposer(bookedReservation) }}
            done={closeBooking} />}
          {bookingUnavailable && <Text accessibilityRole="alert" style={styles.error}>Bu tesis rezervasyona açık değil ya da bulunamadı. Aşağıdan başka bir tesis seçebilirsin.</Text>}
          {!!bookingNotice && <Text accessibilityRole="status" style={styles.error}>{bookingNotice}</Text>}
          {client && member && <SlotAlertPanel alerts={slotAlerts} client={client} member={member}
            openSlot={id => void openSlotAlert(id)} />}
          <FacilityBooking facilities={data.facilities} selection={booking} fixed={bookingSheet === 'facility' && !bookingUnavailable}
            openMap={id => { closeBooking(); openFacilityMap(id) }}
            openListings={facility => { closeBooking(); openNetwork('Açık maçlar', facility.id) }}
            alertFocusSlot={alertFocus?.id} onAlertTile={showAlertTile}
            openFirstAvailable={slot => { booking.selectExactSlot(slot); setAlertFocus({ id: slot.id }) }}
            watched={new Set(slotAlerts.items.filter(item => !item.opened_at).map(item => item.slot_id))}
            pendingWatch={slotAlerts.pending}
            ownSlots={new Set(data.slots.filter(slot => upcoming.some(reservation =>
              reservation.facility === slot.facility && reservation.starts_at === slot.starts_at)).map(slot => slot.id))}
            toggleWatch={(id, enabled) => void slotAlerts.change(id, enabled)} />
        </BottomSheet>}
      </View>}
      {showStudentNav && (offersVisited || tab === 'Fırsatlar') && <View style={[styles.shell, tab !== 'Fırsatlar' && styles.hidden]}>
        <RefreshableScroll ref={offerScroll} onRefresh={refreshOffers} role="main"
          onScroll={onOfferScroll}
          scrollEventThrottle={16} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.toolbar}>
            <Text accessibilityRole="header" style={styles.pageTitle}>Fırsatlar</Text>
            {profileButton}
          </View>
          <Offers key={offerSelection?.version} selectedId={offerSelection?.id} initiallySaved={offerSelection?.saved} openMap={openOfferMap}
            client={client} member={member} savedOffers={savedOffers} reminders={reminders}
            onView={id => trackOffer(id, 'view')} signIn={signInForOffer} {...offerFeed} />
        </RefreshableScroll>
      </View>}
      {(!showStudentNav || (contentTab !== 'Keşfet' && contentTab !== 'Fırsatlar')) &&
        <View style={[styles.shell, mapFromListing && styles.hidden]}>
        <RefreshableScroll onRefresh={refreshStudentPage} refreshDisabled={busy || !!confirmation} role="main" ref={scroll}
          contentContainerStyle={[styles.content, showNetworkCreate && styles.contentAboveAction]} keyboardShouldPersistTaps="handled">
          {member && (!data || !showStudentNav) && profileButton}
          {error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {(!client || !data) && <CampusEntry />}
          {!client ? <Card><Text style={styles.title}>Bağlantı ayarı gerekli</Text><Text style={styles.body}>Pilot ortamını bağlamak için uygulamanın Supabase ayarlarını girin.</Text></Card>
            : member === undefined ? <Text style={styles.body}>Oturum kontrol ediliyor…</Text>
            : !data ? <Card><Text style={styles.body}>Pilot verileri yükleniyor.</Text><Button secondary label="Yenile" onPress={() => void refresh()} /></Card>
            : data.profile.role !== 'student' ? <Card><Text style={styles.title}>Görevli hesabı</Text><Text style={styles.body}>Tesisleri yönetmek için görevli web panelini açın.</Text></Card>
            : <>
              {contentTab !== 'Maçlar' && <View style={styles.toolbar}>
                <Text accessibilityRole="header" maxFontSizeMultiplier={1.65} style={styles.pageTitle}>{tab}</Text>
                {profileButton}
              </View>}


              {tab === 'Benim' && <MySummary balance={data.balance}
                matches={data.applications.filter(item => item.mine && (item.status === 'pending' || item.status === 'accepted')).length
                  + data.listings.filter(item => item.mine && item.status === 'open' && Date.parse(item.starts_at) > now).length}
                openWallet={() => setMySection('Cüzdan')} openMatches={() => openNetwork('Maçlarım')} />}
              {/* Followed hours belong with the student's own things too; the same panel stays in Saat ayırt. */}
              {tab === 'Benim' && client && member && <SlotAlertPanel alerts={slotAlerts} client={client} member={member}
                openSlot={id => void openSlotAlert(id)} />}
              {tab === 'Benim' && <SectionTabs items={['Rezervasyonlar', 'İsteklerim', 'Cüzdan'] as const} selected={mySection}
                onSelect={setMySection} label="Benim bölümleri" />}
              {tab === 'Benim' && mySection === 'İsteklerim' && <MyRequests applications={data.applications} listings={data.listings}
                now={now} labels={requestLabels} schedule={schedule} openMatch={setMatchId} />}
              {tab === 'Benim' && mySection === 'Cüzdan' && <Wallet data={data} openApplications={() => openNetwork('Maçlarım')} />}
              {tab === 'Benim' && mySection === 'Rezervasyonlar' && <Reservations facilities={data.facilities} upcoming={upcoming} history={history} now={now}
                busy={busy || !!confirmation} openFacilities={() => openBooking()}
                openMap={openFacilityMap}
                createListing={item => setComposer(item)}
                openMatch={setMatchId} cancel={reviewCancellation} />}

              {contentTab === 'Maçlar' && client && <CampusNetwork renderHeader={() => <View style={styles.toolbar}>
                <Text accessibilityRole="header" maxFontSizeMultiplier={1.65} style={styles.pageTitle}>Maçlar</Text>
                {profileButton}
              </View>} inbox={teamInbox} facilityFilter={filteredFacility}
                sharedId={requestedListing} closeSharedListing={closeSharedListing}
                facilities={data.facilities} preferredSports={data.preferred_sports ?? []}
                clearFacilityFilter={() => setNetworkFacility(undefined)}
                scrollToTop={() => requestAnimationFrame(() => scroll.current?.scrollTo({ y: 0, animated: false }))}
                listings={data.listings} applications={data.applications}
                upcoming={upcoming} now={now} balance={data.balance} busy={busy || !!confirmation}
                section={networkSection} setSection={setNetworkSection} openMatch={setMatchId}
                apply={reviewApplication} findPlayers={findPlayers} reportCreate={reportNetworkCreate} />}

            </>}
        </RefreshableScroll>
        {showNetworkCreate && <Pressable accessibilityRole="button" onPress={networkCreate} disabled={busy || !!confirmation}
          style={({ pressed }) => [styles.floatingAction, (busy || !!confirmation) && styles.floatingDisabled, pressed && styles.floatingPressed]}>
          <Feather name="plus" size={20} color={color.ink} aria-hidden />
          <Text style={styles.floatingActionText}>Oyuncu bul</Text>
        </Pressable>}
      </View>}
      {matchOpen && client && data && <MatchSheet listing={data.listings.find(item => item.id === matchId)}
        applications={data.applications} facilities={data.facilities} client={client} inbox={teamInbox} demoMode={demoMode}
        balance={data.balance} busy={busy || !!confirmation} now={now} close={() => setMatchId(undefined)}
        clash={(() => { const match = data.listings.find(item => item.id === matchId); return !!match && busyHours(upcoming, data.listings, data.applications).has(match.starts_at) })()}
        apply={reviewApplication} withdraw={reviewWithdrawal} decide={reviewDecision} openMap={openListingMap} openWallet={openWallet} />}
      {composerOpen && data && composer && <FindPlayersSheet composer={composer} setComposer={setComposer} eligible={eligible}
        searching={upcoming.filter(item => !!item.listing_id)}
        busy={busy} error={error} publish={payload => act('create_listing', payload)} bookHour={() => openBooking()}
        showMatch={reservationId => {
          // The reservation carries its match once the dashboard has reloaded after publishing.
          openNetwork('Maçlarım')
          setMatchId(data.reservations.find(item => item.id === reservationId)?.listing_id ?? undefined)
        }} />}
    </View>
    {profileOpen && member && <View style={[styles.shell, walletOpen && styles.hidden]}>
      <StudentProfile key={member} name={profileName} email={email} role={data?.profile.role} close={() => guardProfileExit(closeProfile)}
        onDirtyChange={updateProfileDirty}
        client={client} save={saveProfile} signOut={signOutStudent}
        openWallet={data?.profile.role === 'student' ? openWallet : undefined} />
    </View>}
    {walletOpen && data?.profile.role === 'student' && <View style={styles.shell}>
      <RefreshableScroll onRefresh={refresh} role="main" contentContainerStyle={styles.content}>
        <View style={styles.toolbar}>
          <View style={styles.toolbarTitle}>
            <Pressable ref={walletBack} accessibilityRole="button" accessibilityLabel="Cüzdandan geri dön" onPress={closeWallet} style={styles.iconButton}>
              <Feather name="arrow-left" size={19} color={color.action} aria-hidden />
            </Pressable>
            <Text accessibilityRole="header" style={styles.pageTitle}>Cüzdan</Text>
          </View>
        </View>
        <Wallet data={data} openApplications={() => guardProfileExit(() => { closeWallet(); closeProfile(); openNetwork('Maçlarım') })} />
      </RefreshableScroll>
    </View>}
    {confirmation && data?.profile.role === 'student' && <ConfirmationDialog confirmation={confirmation} slots={data.slots} now={now}
      busy={busy} error={error} confirm={confirm} cancel={() => { setConfirmation(null); dismissError() }} close={() => setConfirmation(null)}
      chooseAlternative={chooseAlternative} reloadAlternatives={reloadAlternatives} />}
    {profileExit && <UnsavedProfileDialog stay={stayOnProfile} leave={leaveProfile} />}
    {showStudentNav && <StudentTabBar selected={accountOpen ? undefined : tab} keyboard={navigationKeys}
      networkUnread={teamInbox.unread} facilityUnread={slotAlerts.unread} onSelect={selectTab} />}
  </SafeAreaView>
}

const styles = StyleSheet.create({
  demoStrip: { alignItems: 'center', paddingVertical: 4, backgroundColor: color.forest },
  demoStripText: { color: color.surface, fontSize: 11, fontWeight: '700' },
  screen: { flex: 1, backgroundColor: color.paper },
  appContent: { flex: 1 },
  mapPage: { flex: 1 },
  hidden: { display: 'none' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  shell: { flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center' },
  content: { paddingHorizontal: 16, paddingBottom: 24, gap: 13 },
  contentAboveAction: { paddingBottom: 88 },
  floatingAction: { position: 'absolute', right: 16, bottom: 16, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 20, borderRadius: 28, backgroundColor: color.accent, borderWidth: 1, borderColor: color.forest,
    shadowColor: color.forest, shadowOpacity: .25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6, userSelect: 'none' },
  floatingDisabled: { opacity: .5 },
  floatingPressed: { transform: [{ scale: .97 }], opacity: .9 },
  floatingActionText: { color: color.ink, fontSize: 16, fontWeight: '800' },
  iconButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 3 },
  toolbarTitle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  toolbarActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  pageTitle: { color: color.ink, flexShrink: 1, fontFamily: displayFont, fontSize: 38, letterSpacing: -.4 },
  title: { color: color.ink, fontSize: 19, fontWeight: '700' },
  body: { color: color.body, fontSize: 15, lineHeight: 22 },
  error: { color: color.danger, backgroundColor: color.dangerTint, padding: 10, borderRadius: 8 },
})
