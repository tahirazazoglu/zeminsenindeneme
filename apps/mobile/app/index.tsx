import { ActivityIndicator, AppState, BackHandler, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Feather from '@expo/vector-icons/Feather'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Link, router, useLocalSearchParams } from 'expo-router'
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentProps, type ComponentRef } from 'react'
import { dateTime, endOfSlot, listingServiceFee, studentMessages, timeLabel, money, type Application, type Facility, type Listing, type Reservation, type Slot, type StudentDetails } from '@zemin/pilot'
import { usePilot } from '@zemin/pilot/react'
import { BookingDock, FacilityBooking, useBookingSelection } from '../components/facility-booking'
import { nearestAvailableSlots, ReservationAlternatives, type AlternativeStatus } from '../components/reservation-alternatives'
import { SlotAlertPanel } from '../components/slot-alert-panel'
import { useSlotAlerts } from '../components/use-slot-alerts'
import { changeSlotPush, listenForSlotAlert, slotPushAvailable } from '../components/slot-push'
import { useTeamInbox } from '../components/use-team-inbox'
import { CampusNetwork, type NetworkSection } from '../components/campus-network'
import { cancellationDeadline, Reservations } from '../components/reservations'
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
import { Button, Card, IconButton, SectionTabs } from '../components/student-controls'
import { client, createStudentRequestId, demoMode } from '../components/mobile-supabase'
import { demoCode, demoEmail } from '../components/demo-client'
import type { Sport } from '../campus/campus-routes'
import { useCampusBookingLinks } from '../campus/campus-links'
import { color, displayFont } from '../components/theme'

const tabs = ['Harita', 'Tesisler', 'Kampüs Ağı', 'Rezervasyonlar', 'Fırsatlar'] as const
type Tab = typeof tabs[number]
type StudentPage = Tab
const facilityViews = ['Rezervasyon', 'Kampüs rehberi'] as const
type FacilityView = typeof facilityViews[number]
const CampusFacilityDirectory = lazy(() => import('../components/campus-facility-directory'))
const CampusExplorer = lazy(() => import('../campus/campus-explorer'))
type ActionConfirmation = { title?: string; label: string; actionLabel?: string; details?: { label: string; value: string }[]; run: () => Promise<boolean> }
type BookingRecovery = { slot: Slot; reason: 'SLOT_TAKEN' | 'INVALID_SLOT'; status: AlternativeStatus }
const tabIcons = {
  Tesisler: 'map-pin',
  Rezervasyonlar: 'calendar',
  Harita: 'map',
  Fırsatlar: 'tag',
  'Kampüs Ağı': 'users',
} satisfies Record<Tab, ComponentProps<typeof Feather>['name']>

export default function StudentApp() {
  const { width } = useWindowDimensions()
  const { facility: requestedFacility, ilan } = useLocalSearchParams<{ facility?: string; ilan?: string | string[] }>()
  const requestedListing = Array.isArray(ilan) ? ilan[0] : ilan
  const { member, email, data, error, busy, authenticate, refresh, act, signOut, dismissError } = usePilot(client, createStudentRequestId, studentMessages)
  const [tab, setTab] = useState<StudentPage>('Harita')
  const [listingMapOpen, setListingMapOpen] = useState(false)
  const mapFromListing = listingMapOpen && tab === 'Harita'
  const contentTab = mapFromListing ? 'Kampüs Ağı' : tab
  const closeSharedListing = useCallback(() => {
    setListingMapOpen(false)
    if (requestedListing) router.setParams({ ilan: undefined })
  }, [requestedListing])
  const navigationKeys = useTabKeyboard(tab)
  const [facilitySport, setFacilitySport] = useState<Sport>()
  const [facilityView, setFacilityView] = useState<FacilityView>()
  const activeFacilityView = facilityView ?? (member ? 'Rezervasyon' : 'Kampüs rehberi')
  const slotAlerts = useSlotAlerts(client, data?.profile.role === 'student' ? member ?? null : null)
  const [pushSlot, setPushSlot] = useState<string>()
  const [alertFocus, setAlertFocus] = useState<{ id: string }>()
  const [bookingNotice, setBookingNotice] = useState('')
  const teamInbox = useTeamInbox(client, data?.profile.role === 'student' ? member ?? null : null, tab === 'Kampüs Ağı')
  const [profileOpen, setProfileOpen] = useState(false)
  const [walletOpen, setWalletOpen] = useState(false)
  const accountOpen = profileOpen || walletOpen
  const walletBack = useRef<ComponentRef<typeof Pressable>>(null)
  const closeWallet = useCallback(() => setWalletOpen(false), [])
  const [updatedProfile, setUpdatedProfile] = useState<{ member: string; name: string }>()
  const profileName = updatedProfile && updatedProfile.member === member ? updatedProfile.name : data?.profile.name
  const profileOrigin = useRef<HTMLElement>(null)
  const profileDirty = useRef(false)
  const [profileExit, setProfileExit] = useState<{ leave: () => void; stay?: () => void }>()
  const updateProfileDirty = useCallback((dirty: boolean) => { profileDirty.current = dirty }, [])
  const closeProfile = useCallback(() => {
    profileDirty.current = false
    setProfileOpen(false)
    const origin = profileOrigin.current
    profileOrigin.current = null
    if (origin) requestAnimationFrame(() => { if (origin.getClientRects().length) origin.focus() })
  }, [])
  const guardProfileExit = useCallback((leave: () => void, stay?: () => void) => {
    if (profileDirty.current) setProfileExit({ leave, stay })
    else leave()
  }, [])
  const stayOnProfile = useCallback(() => {
    setProfileExit(undefined)
    profileExit?.stay?.()
  }, [profileExit])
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
  const offerScroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const offerScrollOffset = useRef(0)
  const offerScrollVersion = useRef(offerSelection?.version)
  const [signInTarget, setSignInTarget] = useState<StudentPage | null>(null)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const [confirmation, setConfirmation] = useState<ActionConfirmation | BookingRecovery | null>(null)
  const [networkFacility, setNetworkFacility] = useState<string>()
  const [networkSection, setNetworkSection] = useState<NetworkSection>('Keşfet')
  const [composer, setComposer] = useState<Reservation | 'picker' | null>(null)
  const refreshOffers = useCallback(() => Promise.all([offerFeed.reload(), savedOffers.reload()]), [offerFeed.reload, savedOffers.reload])
  const refreshStudentPage = useCallback(() => Promise.all([
    refresh(),
    tab === 'Tesisler' ? slotAlerts.refresh() : undefined,
    tab === 'Kampüs Ağı' ? teamInbox.refresh() : undefined,
  ]), [refresh, tab, slotAlerts.refresh, teamInbox.refresh])
  const now = Date.now()
  const booking = useBookingSelection(data?.facilities ?? [], data?.slots ?? [], now)
  const resetBooking = booking.reset
  const bookingRequest = useRef<string | null>(null)
  const [bookingUnavailable, setBookingUnavailable] = useState(false)
  const studentReady = data?.profile.role === 'student'

  useEffect(() => {
    if (!requestedListing || !studentReady) return
    setListingMapOpen(false)
    setNetworkFacility(undefined)
    setNetworkSection('Keşfet')
    setComposer(null)
    setConfirmation(null)
    setTab('Kampüs Ağı')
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
      setFacilityView('Rezervasyon')
      setTab('Tesisler')
      router.setParams({ facility: undefined })
    }
  }, [requestedFacility, requestedListing, data, booking.selectFacility])

  useEffect(() => {
    if (!member) {
      setProfileOpen(false)
      profileDirty.current = false
      setProfileExit(undefined)
      closeWallet()
      setNetworkFacility(undefined)
      setListingMapOpen(false)
      setUpdatedProfile(undefined)
      setConfirmation(null)
      setComposer(null)
      setNetworkSection('Keşfet')
      setTab(current => current === 'Fırsatlar' || current === 'Tesisler' ? current : 'Harita')
      setMapFocus(undefined)
      setBookingUnavailable(false)
      setFacilityView(undefined)
      setBookingNotice('')
      setAlertFocus(undefined)
      resetBooking()
    }
  }, [member, resetBooking, closeWallet])

  useEffect(() => {
    if (!member || !signInTarget) return
    if (!requestedFacility && !requestedListing) {
      if (signInTarget === 'Tesisler') setFacilityView('Rezervasyon')
      setTab(signInTarget)
    }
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
  useEffect(() => {
    if (offerScrollVersion.current !== offerSelection?.version) {
      offerScrollVersion.current = offerSelection?.version
      offerScrollOffset.current = 0
    }
    if (!offersVisible || signInTarget) return
    const y = offerScrollOffset.current
    const frame = requestAnimationFrame(() => offerScroll.current?.scrollTo({ y, animated: false }))
    return () => cancelAnimationFrame(frame)
  }, [offersVisible, offerSelection?.version, signInTarget])
  useEffect(() => { if (walletOpen) walletBack.current?.focus() }, [walletOpen])

  useEffect(() => {
    if (!accountOpen) return
    const close = profileExit ? stayOnProfile : walletOpen ? closeWallet : () => guardProfileExit(closeProfile)
    if (Platform.OS === 'web') {
      const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
      window.addEventListener('keydown', keydown)
      return () => window.removeEventListener('keydown', keydown)
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true })
    return () => subscription.remove()
  }, [accountOpen, walletOpen, closeProfile, closeWallet, profileExit, stayOnProfile, guardProfileExit])

  // Android back unwinds one step at a time instead of leaving the app from any tab.
  // The map tab keeps its own handler for panels and the return to a shared listing.
  useEffect(() => {
    if (Platform.OS !== 'android' || accountOpen) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (confirmation) {
        if (!busy) setConfirmation(null)
        return true
      }
      if (tab === 'Kampüs Ağı' && composer) {
        setComposer(null)
        return true
      }
      if (tab === 'Kampüs Ağı' && networkSection !== 'Keşfet') {
        setNetworkSection('Keşfet')
        return true
      }
      if (tab !== 'Harita') {
        setTab('Harita')
        return true
      }
      return false
    })
    return () => subscription.remove()
  }, [accountOpen, confirmation, busy, tab, composer, networkSection])

  useEffect(() => {
    if (updatedProfile?.member === data?.profile.id && updatedProfile?.name === data?.profile.name) {
      setUpdatedProfile(undefined)
    }
  }, [updatedProfile, data?.profile.id, data?.profile.name])

  async function saveProfile(name: string, details?: StudentDetails): Promise<{ name: string; details?: StudentDetails }> {
    if (!client || !member) throw new Error('Oturum gerekli')
    if (details) {
      const { data: updated, error } = await client.rpc('pilot_save_student_details', { display_name: name, details })
      if (error || typeof updated?.name !== 'string') throw error ?? new Error('Profil kaydedilemedi')
      setUpdatedProfile({ member, name: updated.name })
      void refresh()
      return { name: updated.name, details: { faculty: updated.faculty, department: updated.department,
        study_year: updated.study_year, sports: updated.sports } }
    }

    const { data: updated, error } = await client.rpc('pilot_update_display_name', { display_name: name })
    if (error || typeof updated !== 'string') throw error ?? new Error('Görünen ad kaydedilemedi')
    setUpdatedProfile({ member, name: updated })
    void refresh()
    return { name: updated }
  }

  function trackOffer(id: string, event: 'view' | 'map') {
    if (!client || !member) return
    void Promise.resolve(client.rpc('campus_offer_engagement', { offer_id: id, event_type: event })).catch(() => {})
  }

  function openProfile() {
    if (Platform.OS === 'web' && document.activeElement instanceof HTMLElement) {
      profileOrigin.current = document.activeElement
    }
    setConfirmation(null)
    setProfileOpen(true)
  }

  const showAlertTile = useCallback((tile: ComponentRef<typeof Pressable> | null) => {
    if (!tile || !alertFocus) return
    requestAnimationFrame(() => {
      const inner = scroll.current?.getInnerViewRef()
      if (inner) tile.measureLayout(inner, (_x, top) => scroll.current?.scrollTo({ y: Math.max(0, top - 20), animated: false }))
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
      setFacilityView('Rezervasyon')
      setTab('Tesisler')
      setBookingUnavailable(false)
      setAlertFocus(selected ? { id: selected.id } : undefined)
      if (selected) booking.selectExactSlot(selected)
      else resetBooking()
      setBookingNotice(!selected ? 'Bu saat artık rezervasyona açık değil.' : selected.booked
        ? 'Bu saat yeniden dolmuş. Zil simgesiyle tekrar takip edebilirsin.' : '')
      void slotAlerts.markRead(id)
    })
  }, [refresh, guardProfileExit, closeProfile, closeWallet, closeSharedListing, booking.selectExactSlot, resetBooking, slotAlerts.markRead])

  useEffect(() => listenForSlotAlert(setPushSlot), [])

  useEffect(() => {
    if (!pushSlot || !client || !member || data?.profile.role !== 'student') return
    const abort = new AbortController()
    void client.rpc('pilot_slot_alerts').abortSignal(abort.signal).then(({ data, error }) => {
      if (abort.signal.aborted || error) return
      setPushSlot(undefined)
      if (Array.isArray(data) && data.some(alert => alert.slot_id === pushSlot && alert.opened_at)) void openSlotAlert(pushSlot)
    })
    return () => abort.abort()
  }, [pushSlot, member, data?.profile.role, openSlotAlert])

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

  function reviewApplication(listing: Listing) {
    setConfirmation({
      title: listing.facility_name,
      label: `${dateTime(listing.starts_at)} – ${timeLabel(endOfSlot(listing.starts_at))}`,
      actionLabel: 'Başvuruyu gönder',
      details: [{ label: 'Test bakiyesinde bloke edilecek', value: money(listing.price) }],
      run: () => act('apply', { id: listing.id }),
    })
  }

  function reviewWithdrawal(application: Application, listing: Listing) {
    setConfirmation({
      title: listing.facility_name,
      label: `${dateTime(listing.starts_at)} – ${timeLabel(endOfSlot(listing.starts_at))}`,
      actionLabel: 'Başvuruyu geri çek',
      details: [{ label: 'Test bakiyene iade edilecek', value: money(application.price) }],
      run: () => act('withdraw', { id: application.id }),
    })
  }

  function reviewDecision(id: string, accepted: boolean) {
    const entry = data?.applications.find(item => item.id === id)
    if (!entry) return
    setConfirmation({
      title: entry.student_name,
      label: accepted ? 'Başvuruyu kabul et' : 'Başvuruyu reddet',
      actionLabel: accepted ? 'Kabul et' : 'Reddet',
      details: [accepted
        ? { label: 'Maç başlayınca sana aktarılacak (hizmet bedeli düşülür)', value: money(entry.price - listingServiceFee) }
        : { label: 'Oyuncuya iade edilecek', value: money(entry.price) }],
      run: () => act('decide', { id, accepted }),
    })
  }

  async function loadAlternatives(slot: Slot, reason: BookingRecovery['reason']) {
    const pending: BookingRecovery = { slot, reason, status: 'loading' }
    setConfirmation(pending)
    void slotAlerts.refresh().catch(() => {})
    let status: AlternativeStatus = 'error'
    try {
      if (await refresh()) status = 'ready'
    } catch {
      // The recovery sheet offers a retry without exposing a stale schedule.
    } finally {
      setConfirmation(current => current === pending ? { ...pending, status } : current)
    }
  }

  function reviewReservation(slot: Slot, facility: Facility) {
    const deadline = cancellationDeadline(slot.starts_at, facility.cancel_minutes)
    setConfirmation({
      title: facility.name,
      actionLabel: 'Rezervasyonu onayla',
      label: `${dateTime(slot.starts_at)} – ${timeLabel(endOfSlot(slot.starts_at))}`,
      details: [
        { label: 'Test bakiyesinden düşülecek', value: money(slot.price) },
        { label: 'İptal sınırı', value: Date.parse(deadline) > Date.now() ? dateTime(deadline) : 'İptal süresi geçti' },
      ],
      run: async () => {
        const success = await act('reserve', { id: slot.id, price: slot.price }, async reason => {
          if (reason !== 'SLOT_TAKEN' && reason !== 'INVALID_SLOT') return false
          booking.clearSlot()
          setAlertFocus(undefined)
          await loadAlternatives(slot, reason)
          return true
        })
        if (success) setTab('Rezervasyonlar')
        return success
      },
    })
  }

  function reviewCancellation(item: Reservation) {
    setConfirmation({
      title: 'Rezervasyonu iptal et',
      label: `${item.facility_name} · ${dateTime(item.starts_at)}`,
      actionLabel: 'İptali onayla',
      details: [
        { label: 'Test bakiyesine iade', value: money(item.price) },
        ...(item.listing_id ? [{ label: 'Takım ilanı', value: 'Bağlı ilan kapanır, açık başvuru blokeleri iade edilir.' }] : []),
      ],
      run: () => act('cancel', { id: item.id }),
    })
  }

  function openNetwork(section: NetworkSection, facility?: string) {
    setNetworkFacility(facility)
    setComposer(null)
    setNetworkSection(section)
    openStudentPage('Kampüs Ağı')
  }

  function openStudentPage(page: StudentPage) {
    if (client && !member && page !== 'Harita' && page !== 'Fırsatlar' && page !== 'Tesisler') {
      setSignInTarget(page)
      return
    }
    closeSharedListing()
    setTab(page)
  }

  function openFacilityMap(facilityId: string) {
    setMapFocus({ facilityId })
    setTab('Harita')
  }

  function openListingMap(facilityId: string) {
    setListingMapOpen(true)
    openFacilityMap(facilityId)
  }

  const returnToListing = useCallback(() => {
    setListingMapOpen(false)
    setTab('Kampüs Ağı')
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
      setProfileOpen(false)
      closeWallet()
      closeSharedListing()
      setOfferSelection(previous => ({ id: notificationTarget.offerId, version: (previous?.version ?? 0) + 1 }))
      setTab('Fırsatlar')
    }
  }, [notificationTarget, member, offerFeed.status, offerFeed.offers, closeWallet, closeSharedListing])

  function signInForOffer(id?: string, saved?: boolean) {
    setOfferSelection(previous => ({ id, saved, version: (previous?.version ?? 0) + 1 }))
    setSignInTarget('Fırsatlar')
  }

  function openOfferMap(partnerId: string, campaignId?: string) {
    if (campaignId) trackOffer(campaignId, 'map')
    setMapFocus({ partnerId, campaignId })
    setTab('Harita')
  }

  function changeFacilityView(view: FacilityView) {
    if (view === 'Rezervasyon' && client && !member) {
      setSignInTarget('Tesisler')
      return
    }
    setFacilityView(view)
    if (view === 'Rezervasyon') setBookingUnavailable(false)
    setConfirmation(null)
    setTab('Tesisler')
    scroll.current?.scrollTo({ y: 0, animated: false })
  }

  function openBooking(facilityId?: string) {
    if (facilityId) router.setParams({ facility: facilityId, ilan: undefined })
    else {
      closeSharedListing()
      changeFacilityView('Rezervasyon')
    }
  }

  const upcoming = data?.reservations
    .filter(item => item.status === 'confirmed' && Date.parse(item.starts_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)) ?? []
  const history = data?.reservations.filter(item => item.status === 'cancelled' || Date.parse(item.starts_at) <= now) ?? []

  if (client && member === null && (signInTarget || requestedFacility || requestedListing)) {
    return <StudentSignIn busy={busy} error={error} authenticate={authenticate}
      onDemo={demoMode ? () => { void authenticate(demoEmail, demoCode) } : undefined}
      returnLabel={tab === 'Tesisler' ? 'Tesislere dön' : signInTarget === 'Fırsatlar' ? 'Fırsatlara dön' : undefined} onReturnToMap={() => {
      setSignInTarget(null)
      if (requestedFacility || requestedListing) router.setParams({ facility: undefined, ilan: undefined })
      if (tab !== 'Tesisler') setTab(signInTarget === 'Fırsatlar' ? 'Fırsatlar' : 'Harita')
    }} />
  }

  const showStudentNav = !data || data.profile.role === 'student'
  const showingDirectory = showStudentNav && tab === 'Tesisler' && (activeFacilityView === 'Kampüs rehberi' || !member)
  const filteredFacility = data?.facilities.find(facility => facility.id === networkFacility)
  const profileButton = member && <ProfileEntry name={profileName} onPress={openProfile} />

  return <SafeAreaView style={styles.screen}>
    {demoMode && <View style={styles.demoStrip}><Text style={styles.demoStripText}>Demo · Örnek veriler</Text></View>}
    <View style={[styles.appContent, accountOpen && styles.hidden]}>
      {showStudentNav && <View role="main" style={[styles.mapPage, tab !== 'Harita' && styles.hidden]}>
        <Suspense fallback={<View style={styles.loading}>
          <ActivityIndicator accessibilityLabel="Harita yükleniyor" color={color.action} />
        </View>}>
          <CampusExplorer
            focusRequest={mapFocus}
            active={tab === 'Harita' && !accountOpen}
            bookingLinks={campusBookingLinks}
            nextAvailable={data?.profile.role === 'student' ? booking.nextAvailable : undefined}
            offers={offerFeed.offers}
            partners={offerFeed.partners}
            onOpenOffer={openOffer}
            teamUnread={teamInbox.unread}
            onOpenListings={mapFromListing ? returnToListing : () => openNetwork('Keşfet')}
            onReturnToListing={mapFromListing ? returnToListing : undefined}
            onOpenFacilityListings={id => openNetwork('Keşfet', id)}
            onOpenBooking={openBooking}
            account={profileButton || undefined}
            notice={studentReady && upcoming[0] && !mapFromListing ? <NextMatch reservation={upcoming[0]} now={now}
              mapKey={data?.facilities.find(item => item.id === upcoming[0].facility)?.campus_map_key}
              openMap={openFacilityMap} openDetails={() => setTab('Rezervasyonlar')} /> : undefined}
            onSignIn={client && member === null ? () => setSignInTarget('Harita') : undefined}
            signInLabel={demoMode ? 'Demoyu aç' : undefined}
          />
        </Suspense>
      </View>}
      {showStudentNav && (offersVisited || tab === 'Fırsatlar') && <View style={[styles.shell, tab !== 'Fırsatlar' && styles.hidden]}>
        <RefreshableScroll ref={offerScroll} onRefresh={refreshOffers} role="main"
          onScroll={event => { if (offersVisible) offerScrollOffset.current = Math.max(0, event.nativeEvent.contentOffset.y) }}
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
      {showingDirectory && <View style={styles.shell}>
        <RefreshableScroll onRefresh={reloadBookingLinks} role="main" contentContainerStyle={styles.content}>
          <View style={styles.toolbar}>
            <Text accessibilityRole="header" style={styles.pageTitle}>Tesisler</Text>
            {profileButton}
          </View>
          {client && <SectionTabs items={facilityViews} selected="Kampüs rehberi" onSelect={changeFacilityView} label="Tesisler görünümü" />}
          <Suspense fallback={<ActivityIndicator accessibilityLabel="Tesis rehberi yükleniyor" color={color.action} />}>
            <CampusFacilityDirectory links={campusBookingLinks} openMap={openFacilityMap} reserve={openBooking}
              sport={facilitySport} selectSport={setFacilitySport} />
          </Suspense>
        </RefreshableScroll>
      </View>}
      {!showingDirectory && (!showStudentNav || (contentTab !== 'Harita' && contentTab !== 'Fırsatlar')) &&
        <View style={[styles.shell, mapFromListing && styles.hidden]}>
        <RefreshableScroll onRefresh={refreshStudentPage} refreshDisabled={busy || !!confirmation} role="main" ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {member && (!data || !showStudentNav) && profileButton}
          {error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {(!client || !data) && <CampusEntry />}
          {!client ? <Card><Text style={styles.title}>Bağlantı ayarı gerekli</Text><Text style={styles.body}>Pilot ortamını bağlamak için uygulamanın Supabase ayarlarını girin.</Text></Card>
            : member === undefined ? <Text style={styles.body}>Oturum kontrol ediliyor…</Text>
            : !data ? <Card><Text style={styles.body}>Pilot verileri yükleniyor.</Text><Button secondary label="Yenile" onPress={() => void refresh()} /></Card>
            : data.profile.role !== 'student' ? <Card><Text style={styles.title}>Görevli hesabı</Text><Text style={styles.body}>Tesisleri yönetmek için görevli web panelini açın.</Text></Card>
            : <>
              {contentTab !== 'Kampüs Ağı' && <View style={styles.toolbar}>
                <Text accessibilityRole="header" maxFontSizeMultiplier={1.65} style={styles.pageTitle}>{tab}</Text>
                {profileButton}
              </View>}
              {confirmation && <Modal visible transparent animationType="none" onRequestClose={() => { if (!busy) { setConfirmation(null); dismissError() } }}>
                <View style={styles.overlay}>
                  <SafeAreaView edges={['bottom']} accessibilityViewIsModal style={styles.dialog}>
                    <ScrollView bounces={false} contentContainerStyle={styles.dialogContent}>
                      {'slot' in confirmation ? <>
                        <Text accessibilityRole="header" style={styles.dialogTitle}>
                          {confirmation.reason === 'SLOT_TAKEN' ? 'Bu saat doldu' : 'Bu saat artık açık değil'}
                        </Text>
                        <Text style={styles.body}>{confirmation.slot.facility_name}</Text>
                        <ReservationAlternatives
                          slots={confirmation.status === 'ready' ? nearestAvailableSlots(data.slots, confirmation.slot, now) : []}
                          status={confirmation.status} busy={busy}
                          choose={slot => {
                            const facility = data.facilities.find(item => item.id === slot.facility)
                            if (!facility || Date.parse(slot.starts_at) <= Date.now()) {
                              void loadAlternatives(confirmation.slot, confirmation.reason)
                              return
                            }
                            booking.selectExactSlot(slot)
                            setAlertFocus({ id: slot.id })
                            reviewReservation(slot, facility)
                          }}
                          reload={() => void loadAlternatives(confirmation.slot, confirmation.reason)}
                          close={() => setConfirmation(null)}
                        />
                      </> : <>
                        <Text accessibilityRole="header" style={styles.dialogTitle}>{confirmation.title ?? 'İşlemi onayla'}</Text>
                        <Text style={styles.body}>{confirmation.label}</Text>
                        {confirmation.details?.map(detail => <View key={detail.label} style={styles.detail}>
                          <Text style={styles.small}>{detail.label}</Text>
                          <Text style={styles.detailValue}>{detail.value}</Text>
                        </View>)}
                        {error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
                        <View style={styles.dialogActions}>
                          <Button label={confirmation.actionLabel ?? 'Onayla'} disabled={busy}
                            onPress={() => void confirmation.run().then(ok => {
                              if (ok) setConfirmation(current => current === confirmation ? null : current)
                            })} />
                          <Button label="Vazgeç" secondary disabled={busy} onPress={() => { setConfirmation(null); dismissError() }} />
                        </View>
                      </>}
                    </ScrollView>
                  </SafeAreaView>
                </View>
              </Modal>}

              {tab === 'Tesisler' && <>
                <SectionTabs items={facilityViews} selected="Rezervasyon" onSelect={changeFacilityView} label="Tesisler görünümü" />
                {bookingUnavailable && <Text accessibilityRole="alert" style={styles.error}>Bu saha şu anda pilot rezervasyonuna açık değil.</Text>}
                {!!bookingNotice && <Text accessibilityRole="status" style={styles.error}>{bookingNotice}</Text>}
                {client && member && <SlotAlertPanel alerts={slotAlerts} client={client} member={member}
                  openSlot={id => void openSlotAlert(id)} />}
                <FacilityBooking facilities={data.facilities} selection={booking} openMap={openFacilityMap}
                  openListings={facility => openNetwork('Keşfet', facility.id)}
                  alertFocusSlot={alertFocus?.id} onAlertTile={showAlertTile}
                  openFirstAvailable={slot => { booking.selectExactSlot(slot); setAlertFocus({ id: slot.id }) }}
                  watched={new Set(slotAlerts.items.filter(item => !item.opened_at).map(item => item.slot_id))}
                  pendingWatch={slotAlerts.pending}
                  ownSlots={new Set(data.slots.filter(slot => upcoming.some(reservation =>
                    reservation.facility === slot.facility && reservation.starts_at === slot.starts_at)).map(slot => slot.id))}
                  toggleWatch={(id, enabled) => void slotAlerts.change(id, enabled)} />
              </>}

              {tab === 'Rezervasyonlar' && <Reservations facilities={data.facilities} upcoming={upcoming} history={history} now={now}
                busy={busy || !!confirmation} openFacilities={() => openBooking()}
                openMap={openFacilityMap}
                createListing={item => { setNetworkFacility(undefined); setComposer(item); setTab('Kampüs Ağı') }}
                openListings={() => openNetwork('İlanlarım')} cancel={reviewCancellation} />}

              {contentTab === 'Kampüs Ağı' && client && <CampusNetwork renderHeader={(create, filter) => <View style={styles.toolbar}>
                <Text accessibilityRole="header" maxFontSizeMultiplier={1.65}
                  style={[styles.pageTitle, !!filter && width < 350 && styles.compactNetworkTitle]}>Kampüs Ağı</Text>
                <View style={styles.toolbarActions}>
                  {filter}
                  {create && <IconButton icon="plus" label="İlan aç" onPress={create} disabled={busy || !!confirmation} tinted />}
                  {profileButton}
                </View>
              </View>} client={client} inbox={teamInbox} facilityFilter={filteredFacility}
                sharedId={requestedListing} closeSharedListing={closeSharedListing} demoMode={demoMode}
                facilities={data.facilities} preferredSports={data.preferred_sports ?? []}
                clearFacilityFilter={() => setNetworkFacility(undefined)} openWallet={() => setWalletOpen(true)}
                scrollToTop={() => requestAnimationFrame(() => scroll.current?.scrollTo({ y: 0, animated: false }))}
                listings={data.listings} applications={data.applications}
                upcoming={upcoming} now={now} balance={data.balance} busy={busy || !!confirmation}
                section={networkSection} setSection={setNetworkSection} composer={composer} setComposer={setComposer} openFacilities={() => { setComposer(null); openBooking() }}
                apply={reviewApplication} openMap={openListingMap}
                decide={reviewDecision} withdraw={reviewWithdrawal}
                publish={payload => act('create_listing', payload)} />}

            </>}
        </RefreshableScroll>
        {data?.profile.role === 'student' && tab === 'Tesisler' && booking.selected && booking.facility && (
          <BookingDock slot={booking.selected} balance={data.balance} busy={busy || !!confirmation} openWallet={() => setWalletOpen(true)}
            onContinue={() => {
              if (booking.selected && booking.facility) reviewReservation(booking.selected, booking.facility)
            }} />
        )}
      </View>}
    </View>
    {profileOpen && member && <View style={[styles.shell, walletOpen && styles.hidden]}>
      <StudentProfile key={member} name={profileName} email={email} role={data?.profile.role} close={() => guardProfileExit(closeProfile)}
        onDirtyChange={updateProfileDirty}
        client={client} save={saveProfile} signOut={signOutStudent}
        openWallet={data?.profile.role === 'student' ? () => setWalletOpen(true) : undefined} />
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
        <Wallet data={data} openApplications={() => guardProfileExit(() => { closeWallet(); closeProfile(); openNetwork('Başvurularım') })} />
      </RefreshableScroll>
    </View>}
    {profileExit && <Modal visible transparent animationType="none" onRequestClose={stayOnProfile}>
      <View style={styles.overlay}>
        <SafeAreaView edges={['bottom']} accessibilityViewIsModal role="alertdialog" aria-modal accessibilityLabel="Kaydedilmemiş değişiklikler" style={styles.dialog}>
          <View style={styles.dialogContent}>
            <Text accessibilityRole="header" style={styles.dialogTitle}>Değişiklikler kaydedilmedi</Text>
            <View style={styles.dialogActions}>
              <Button label="Düzenlemeye dön" onPress={stayOnProfile} />
              <Button label="Değişiklikleri bırak" secondary onPress={() => {
                setProfileExit(undefined)
                profileExit.leave()
              }} />
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>}
    {showStudentNav && <View role="navigation" accessibilityLabel="Öğrenci bölümleri">
      <View accessibilityRole="tablist" accessibilityLabel="Öğrenci menüsü" style={styles.nav} {...navigationKeys.group}>
        {tabs.map(label => {
          const active = !accountOpen && tab === label
          const unread = label === 'Kampüs Ağı' ? teamInbox.unread : label === 'Tesisler' ? slotAlerts.unread : 0
          return <Pressable key={label} accessibilityRole="tab" aria-selected={active} {...navigationKeys.tab(label)}
            accessibilityLabel={unread ? `${label}, ${unread} ${label === 'Tesisler' ? 'yeni boş saat' : 'okunmamış mesaj'}` : label}
            onPress={() => guardProfileExit(() => {
              closeWallet()
              closeProfile()
              if (label === 'Tesisler') {
                setBookingNotice('')
                setAlertFocus(undefined)
                if (member && slotAlerts.unread) setFacilityView('Rezervasyon')
              }
              if (label === 'Kampüs Ağı' && mapFromListing) returnToListing()
              else if (label === 'Kampüs Ağı' && tab !== label) openNetwork('Keşfet')
              else openStudentPage(label)
              setConfirmation(null)
              setComposer(null)
            })} style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
            <View style={[styles.tabIcon, active && styles.activeIcon]} aria-hidden>
              <Feather name={tabIcons[label]} color={active ? color.forest : color.muted} size={23} />
              {unread > 0 && <View style={styles.tabBadge}><Text style={styles.tabBadgeText}>{unread > 99 ? '99+' : unread}</Text></View>}
            </View>
          </Pressable>
        })}
      </View>
    </View>}
  </SafeAreaView>
}

function CampusEntry() {
  return <Link href="/campus" asChild>
    <Pressable accessibilityRole="link" accessibilityLabel="Çiftlikköy Kampüsü, 3B harita ve yaya rotaları">
      {({ pressed }) => <View style={[styles.campusEntry, pressed && styles.pressed]}>
        <View style={styles.campusIcon}>
          <Feather name="map" size={20} color={color.action} aria-hidden />
        </View>
        <View style={styles.campusCopy}>
          <Text style={styles.campusTitle}>Çiftlikköy Kampüsü</Text>
          <Text style={styles.campusNote}>3B harita ve yaya rotaları</Text>
        </View>
        <Feather name="arrow-up-right" size={20} color={color.action} aria-hidden />
      </View>}
    </Pressable>
  </Link>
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
  iconButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 3 },
  toolbarTitle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  toolbarActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  campusEntry: { backgroundColor: color.tint, minHeight: 62, padding: 9, paddingRight: 13, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  campusIcon: { width: 38, height: 38, borderColor: '#9aa991', borderWidth: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  campusCopy: { flex: 1, minWidth: 0, gap: 2 },
  campusTitle: { fontWeight: '800', fontSize: 15, color: color.ink },
  campusNote: { color: color.muted, fontSize: 13 },
  pageTitle: { color: color.ink, flexShrink: 1, fontFamily: displayFont, fontSize: 38, letterSpacing: -.4 },
  compactNetworkTitle: { fontSize: 33 },
  title: { color: color.ink, fontSize: 19, fontWeight: '700' },
  body: { color: color.body, fontSize: 15, lineHeight: 22 },
  small: { color: color.muted, fontSize: 13, lineHeight: 19 },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: '#10241da8' },
  dialog: { width: '100%', maxWidth: 680, maxHeight: '85%', backgroundColor: color.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  dialogContent: { padding: 20, gap: 12 },
  dialogTitle: { color: color.ink, fontFamily: displayFont, fontSize: 32 },
  dialogActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 5 },
  detail: { borderTopColor: color.line, borderTopWidth: 1, paddingTop: 8, gap: 3 },
  detailValue: { color: color.ink, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.76 },
  error: { color: color.danger, backgroundColor: color.dangerTint, padding: 10, borderRadius: 8 },
  nav: { width: '100%', maxWidth: 680, alignSelf: 'center', backgroundColor: color.paper, borderTopWidth: 1, borderColor: color.line, flexDirection: 'row', padding: 4, gap: 2 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52 },
  tabIcon: { alignItems: 'center', justifyContent: 'center', width: 44, minHeight: 36, borderRadius: 9 },
  tabBadge: { position: 'absolute', left: 30, top: 0, borderRadius: 9, backgroundColor: color.forest, minWidth: 17, minHeight: 17, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  tabBadgeText: { color: color.surface, fontSize: 10, fontWeight: '800' },
  activeIcon: { backgroundColor: color.accent },
})
