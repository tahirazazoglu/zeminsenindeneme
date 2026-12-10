import { dayLabel, timeLabel, type CampusOffer, type CampusPartner, type Slot } from '@zemin/pilot'
import Feather from '@expo/vector-icons/Feather'
import * as Location from 'expo-location'
import { Link, router } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react'
import {
  AccessibilityInfo, ActivityIndicator, BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text,
  TextInput, View, useWindowDimensions,
} from 'react-native'
import { CampusMap } from './campus-map'
import {
  campusFacilities, campusLandmarks, findCampusRoute, inCampusCoverage,
  type CampusFacility, type Coordinate, type RouteOrigin, type Sport,
} from './campus-routes'
import type { CameraAction, CampusMapProps, MapMode } from './map-bridge'
import { color, displayFont } from '../components/theme'

type Icon = ComponentProps<typeof Feather>['name']
const sports: Record<Sport, { title: string; icon: Icon }> = {
  football: { title: 'Futbol', icon: 'target' },
  tennis: { title: 'Tenis', icon: 'crosshair' },
  basketball: { title: 'Basketbol', icon: 'circle' },
  running: { title: 'Atletizm', icon: 'activity' },
  swimming: { title: 'Yüzme', icon: 'droplet' },
}
const formatNumber = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 })
const noCoordinates: Coordinate[] = []
const noOffers: CampusOffer[] = []
const noPartners: CampusPartner[] = []
const mapAttribution = 'https://www.openstreetmap.org/copyright'
const terrainAttribution = 'https://registry.opendata.aws/terrain-tiles/'
const facilityGuide = 'https://sks.mersin.edu.tr/tr/idari/saglik-kultur-ve-spor-daire-baskanligi/hizmetlerimiz/sosyal-tesisler/spor-tesisleri/'
const reducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)') : null

const normalize = (value: string) => value.toLocaleLowerCase('tr-TR')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('ı', 'i').trim()

function directionsURL([longitude, latitude]: Coordinate) {
  return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=walking` as const
}

function distanceLabel(metres: number) {
  return metres >= 1000 ? `${formatNumber.format(metres / 1000)} km` : `${metres} m`
}

// React Native Web exposes the radio semantics. Handle arrow navigation inside each group.
const radioKeys: Pick<ComponentProps<typeof View>, 'onKeyDown'> | undefined = Platform.OS === 'web' ? {
  onKeyDown(nativeEvent) {
    const event = nativeEvent as unknown as KeyboardEvent<HTMLDivElement>
    const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1
      : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0
    if (!step) return
    const radios = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([aria-disabled="true"])'))
    const active = radios.indexOf((event.target as HTMLElement).closest('[role="radio"]') as HTMLElement)
    if (active < 0 || radios.length < 2) return
    event.preventDefault()
    const next = radios[(active + step + radios.length) % radios.length]
    next.focus()
    next.click()
  },
} : undefined

type CampusExplorerProps = {
  active?: boolean
  facilityId?: string
  bookingLinks?: { facility_id: string; map_key: string }[]
  nextAvailable?: ReadonlyMap<string, Slot>
  focusRequest?: { facilityId: string } | { partnerId: string; campaignId?: string }
  offers?: CampusOffer[]
  partners?: CampusPartner[]
  onOpenOffer?: (id: string) => void
  onOpenListings?: () => void
  onReturnToListing?: () => void
  onOpenFacilityListings?: (facilityId: string) => void
  teamUnread?: number
  onOpenBooking?: (facilityId?: string) => void
  onSignIn?: () => void
  signInLabel?: string
  account?: React.ReactNode
  /** Shown under the map shortcuts while no panel is open. */
  notice?: React.ReactNode
}

export default function CampusExplorer({ active = true, facilityId, bookingLinks, nextAvailable, focusRequest, offers = noOffers, partners = noPartners, onOpenOffer, onOpenListings, onReturnToListing, onOpenFacilityListings, onOpenBooking, onSignIn, signInLabel = 'Giriş yap', account, notice, teamUnread }: CampusExplorerProps) {
  const linkedFacility = campusFacilities.find(place => place.id === facilityId) ?? null
  const { fontScale } = useWindowDimensions()
  const gridFilters = fontScale < 1.55
  const [showOffers, setShowOffers] = useState(true)
  const [selectedPartnerPoint, setSelectedPartnerPoint] = useState<{ id: string; campaignId?: string }>()
  const now = Date.now()
  const sponsored = (offer: CampusOffer) => Boolean(offer.sponsored_until && Date.parse(offer.sponsored_until) > now)
  const selectedPartner = partners.find(partner => partner.id === selectedPartnerPoint?.id)
  const partnerOffers = offers.filter(offer => offer.business_id === selectedPartner?.id)
  const selectedOffer = partnerOffers.find(offer => offer.id === selectedPartnerPoint?.campaignId) ?? partnerOffers.find(sponsored) ?? partnerOffers[0]
  const lastFocusRequest = useRef<CampusExplorerProps['focusRequest']>(undefined)
  const [panel, setPanel] = useState<'list' | 'details' | null>(null)
  const [headerHeight, setHeaderHeight] = useState(155)
  const [selectionHeight, setSelectionHeight] = useState(0)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Sport | null>(null)
  const [selected, setSelected] = useState<CampusFacility | null>(linkedFacility)
  const selectedBooking = bookingLinks?.find(link => link.map_key === selected?.id)?.facility_id
  const nextSlot = selectedBooking ? nextAvailable?.get(selectedBooking) : undefined
  const availability = !selectedBooking || !nextAvailable ? null
    : nextSlot ? `İlk boş saat · ${dayLabel(nextSlot.starts_at)} ${timeLabel(nextSlot.starts_at)}` : 'Boş saat yok'
  const selectionVisible = !!((selected || selectedPartner) && !panel)
  const liftedControls = selectionVisible ? { bottom: Math.max(112, 52 + selectionHeight) } : undefined
  const [origin, setOrigin] = useState<RouteOrigin>(campusLandmarks[0])
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState('')
  const locationRequest = useRef(0)
  const [showRoute, setShowRoute] = useState(false)
  const [mode, setMode] = useState<MapMode>('3d')
  const [engine, setEngine] = useState<'loading' | 'error' | MapMode>('loading')
  const [mapInstance, setMapInstance] = useState(0)
  const [reduced, setReduced] = useState(reducedMotion?.matches ?? true)
  const [camera, setCamera] = useState<{ id: number; type: CameraAction }>(
    linkedFacility ? { id: 1, type: 'focus' } : { id: 0, type: 'overview' },
  )
  const canUseMap = engine === '2d' || engine === '3d'

  useEffect(() => {
    if (Platform.OS === 'web' && reducedMotion) {
      const preference = reducedMotion
      const change = (event: MediaQueryListEvent) => setReduced(event.matches)
      setReduced(preference.matches)
      preference.addEventListener('change', change)
      return () => preference.removeEventListener('change', change)
    }
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    let mounted = true
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setReduced(value) }).catch(() => {})
    return () => { mounted = false; subscription.remove() }
  }, [])

  useEffect(() => {
    if (engine !== 'loading') return
    const timeout = setTimeout(() => setEngine(current => current === 'loading' ? 'error' : current), 9000)
    return () => clearTimeout(timeout)
  }, [engine, mapInstance])

  useEffect(() => () => { locationRequest.current += 1 }, [])

  const requestCamera = useCallback((type: CameraAction) => setCamera(previous => ({ id: previous.id + 1, type })), [])
  const chooseFacility = useCallback((facility: CampusFacility) => {
    locationRequest.current += 1
    setSelectedPartnerPoint(undefined)
    setSelected(facility)
    setShowRoute(false)
    setLocating(false)
    setLocationError('')
    requestCamera('focus')
  }, [requestCamera])

  const choosePartner = useCallback((id: string, campaignId?: string) => {
    locationRequest.current += 1
    setLocating(false)
    setLocationError('')
    setPanel(null)
    setSelected(null)
    setShowRoute(false)
    setShowOffers(true)
    setSelectedPartnerPoint({ id, campaignId })
    requestCamera('focus')
  }, [requestCamera])

  useEffect(() => {
    if (!focusRequest || lastFocusRequest.current === focusRequest) return
    if ('partnerId' in focusRequest) {
      if (!partners.some(partner => partner.id === focusRequest.partnerId)) return
      choosePartner(focusRequest.partnerId, focusRequest.campaignId)
    } else {
      const facility = campusFacilities.find(place => place.id === focusRequest.facilityId)
      if (!facility) return
      setPanel(null)
      setQuery('')
      setFilter(null)
      chooseFacility(facility)
    }
    lastFocusRequest.current = focusRequest
  }, [focusRequest, partners, chooseFacility, choosePartner])

  const clearSelection = useCallback(() => {
    locationRequest.current += 1
    setSelected(null)
    setSelectedPartnerPoint(undefined)
    setShowRoute(false)
    setLocating(false)
    setLocationError('')
    setPanel(null)
    requestCamera('overview')
  }, [requestCamera])

  const dismissContext = useCallback(() => {
    if (!active) return false
    if (!panel && !selected && !selectedPartner) {
      if (!onReturnToListing) return false
      onReturnToListing()
      return true
    }
    Keyboard.dismiss()
    if (panel) setPanel(null)
    else clearSelection()
    return true
  }, [active, panel, selected, selectedPartner, clearSelection, onReturnToListing])

  useEffect(() => {
    if (Platform.OS === 'web') {
      const escape = (event: globalThis.KeyboardEvent) => {
        if (event.key === 'Escape' && dismissContext()) event.preventDefault()
      }
      window.addEventListener('keydown', escape)
      return () => window.removeEventListener('keydown', escape)
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', dismissContext)
    return () => subscription.remove()
  }, [dismissContext])

  const onMapEvent: CampusMapProps['onEvent'] = useCallback(event => {
    if (event.type === 'ready') {
      setEngine(event.mode)
      if (event.mode === '2d') setMode('2d')
    } else if (event.type === 'error') {
      setEngine('error')
    } else if (event.type === 'dismiss') {
      dismissContext()
    } else if (event.type === 'offer') {
      if (partners.some(partner => partner.id === event.id)) choosePartner(event.id)
    } else {
      const facility = campusFacilities.find(place => place.id === event.id)
      if (facility) chooseFacility(facility)
    }
  }, [chooseFacility, choosePartner, partners, dismissContext])

  const plannedRoute = useMemo(() => selected ?
    findCampusRoute(origin.coordinate, selected.coordinate) : null, [origin, selected])
  const route = showRoute ? plannedRoute : null
  const search = normalize(query)
  const filtered = useMemo(() => campusFacilities.filter(place => (!filter || filter === place.category) &&
    (!search || normalize(`${place.name} ${place.description} ${sports[place.category].title}`).includes(search))), [search, filter])
  const mapState = useMemo<CampusMapProps['state']>(() => {
    const time = Date.now()
    const promoted = new Set(offers.filter(offer => offer.sponsored_until && Date.parse(offer.sponsored_until) > time)
      .map(offer => offer.business_id))
    return {
      selected: selected?.id ?? selectedPartner?.id ?? null,
      offers: showOffers ? partners.map(partner => ({
        id: partner.id, name: partner.name, coordinate: [partner.longitude, partner.latitude] as Coordinate,
        sponsored: promoted.has(partner.id),
      })) : [],
      visible: filtered.map(place => place.id),
      route: route?.coordinates ?? noCoordinates,
      startName: route ? origin.name : '',
      headerHeight,
      selectionHeight: selectionVisible ? selectionHeight : 0,
      mode,
      camera,
      reduced,
    }
  }, [selected?.id, selectedPartner?.id, partners, offers, showOffers, filtered, route, origin.name, headerHeight, selectionHeight, selectionVisible, mode, camera, reduced])

  function chooseFromList(place: CampusFacility) {
    Keyboard.dismiss()
    chooseFacility(place)
    setPanel(null)
  }

  function showWalkingRoute() {
    setShowRoute(true)
    if (plannedRoute) requestCamera('route')
    setPanel(plannedRoute && canUseMap ? null : 'details')
  }

  function setPerspective(next: MapMode) {
    if (next === mode || (next === '3d' && engine !== '3d')) return
    setMode(next)
    requestCamera('perspective')
  }

  function restartMap() {
    setEngine('loading')
    setMode('3d')
    setMapInstance(previous => previous + 1)
    requestCamera(showRoute && route ? 'route' : selected ? 'focus' : 'overview')
  }

  async function useCurrentLocation() {
    if (locating) return
    const request = ++locationRequest.current
    let timeout: ReturnType<typeof setTimeout> | undefined
    setLocating(true)
    setLocationError('')
    try {
      const permission = await Location.requestForegroundPermissionsAsync()
      if (locationRequest.current !== request) return
      if (!permission.granted) {
        setLocationError('Konum izni kapalı. Bir kampüs noktası seçebilirsin.')
        return
      }
      const position = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), 9000) }),
      ])
      if (locationRequest.current !== request) return
      const coords = position?.coords
      if (!coords || coords.accuracy === null || coords.accuracy > 120) {
        setLocationError('Yeterince hassas bir konum alınamadı. Bir kampüs noktası seçebilirsin.')
        return
      }
      const coordinate: Coordinate = [coords.longitude, coords.latitude]
      if (!inCampusCoverage(coordinate)) {
        setLocationError('Konumun kampüs haritasının dışında. Bir kampüs noktası seçebilirsin.')
        return
      }
      setOrigin({ id: 'current-location', name: 'Konumum', coordinate })
      requestCamera('route')
    } catch {
      if (locationRequest.current === request) setLocationError('Konum alınamadı. Bir kampüs noktası seçebilirsin.')
    } finally {
      clearTimeout(timeout)
      if (locationRequest.current === request) setLocating(false)
    }
  }

  return <View style={styles.screen}>
    <View style={styles.mapLayer} pointerEvents={panel ? 'none' : 'auto'} aria-hidden={!!panel}>
      <CampusMap key={mapInstance} state={mapState} onEvent={onMapEvent} interactive={active && !panel} />
      {canUseMap && !panel && <>
        <View style={[styles.legend, liftedControls && { bottom: liftedControls.bottom + 56 }]} aria-hidden>
          <View style={styles.legendItem}><View style={styles.legendFacility} /><Text style={styles.legendText}>Tesis</Text></View>
          {showOffers && partners.length > 0 && <View style={styles.legendItem}><View style={styles.legendOffer} /><Text style={styles.legendText}>Fırsat</Text></View>}
        </View>
        <View style={[styles.mapModes, liftedControls]} accessibilityRole="radiogroup" accessibilityLabel="Harita görünümü" {...radioKeys}>
          {(['3d', '2d'] as const).map(item => {
            const active = mode === item
            const disabled = item === '3d' && engine === '2d'
            return <Pressable key={item} accessibilityRole="radio" accessibilityLabel={item === '3d' ? '3D, üç boyutlu harita' : '2D, düz harita'}
              aria-checked={active} aria-disabled={disabled} disabled={disabled} onPress={() => setPerspective(item)}
              style={({ pressed }) => [styles.mode, active && styles.activeMode, disabled && styles.disabled, pressed && styles.pressed]}>
              <Text style={[styles.modeText, active && styles.activeModeText]}>{item.toUpperCase()}</Text>
            </Pressable>
          })}
        </View>
        <View style={[styles.mapTools, liftedControls]}>
          {partners.length > 0 && <Pressable accessibilityRole="checkbox" accessibilityLabel="Haritadaki fırsatlar"
            aria-checked={showOffers} onPress={() => {
              if (showOffers && selectedPartner) clearSelection()
              setShowOffers(!showOffers)
            }} style={[styles.mapTool, showOffers && styles.activeMode]}>
            <Feather name="tag" size={18} color={showOffers ? color.ink : color.surface} aria-hidden />
          </Pressable>}
          <MapTool icon="maximize" label="Kampüsün tamamını göster" action={() => requestCamera('overview')} />
          <MapTool icon="plus" label="Yakınlaştır" action={() => requestCamera('zoom-in')} />
          <MapTool icon="minus" label="Uzaklaştır" action={() => requestCamera('zoom-out')} />
        </View>
        <Link href={mapAttribution} target="_blank" rel="noopener noreferrer" asChild>
          <Pressable accessibilityRole="link" accessibilityLabel="© OpenStreetMap katkıcıları ve veri lisansı" style={styles.attribution}>
            <Text maxFontSizeMultiplier={1.65} style={styles.attributionText}>© OpenStreetMap</Text>
          </Pressable>
        </Link>
        {engine === '3d' && <Link href={terrainAttribution} target="_blank" rel="noopener noreferrer" asChild>
          <Pressable accessibilityRole="link" accessibilityLabel="Arazi verisi ve model bilgisi" style={styles.terrainCredit}>
            <Text style={styles.attributionText}>Arazi verisi</Text>
          </Pressable>
        </Link>}
      </>}
      {!canUseMap && <View style={styles.mapNotice}>
        {engine === 'loading' ? <ActivityIndicator color={color.accent} accessibilityLabel="Kampüs haritası yükleniyor" /> : <>
          <Text style={styles.mapNoticeText}>Harita açılamadı.</Text>
          <Pressable accessibilityRole="button" onPress={restartMap} style={styles.retry}>
            <Text style={styles.retryText}>Haritayı yeniden yükle</Text>
          </Pressable>
        </>}
      </View>}
    </View>

    <KeyboardAvoidingView style={styles.workspace} pointerEvents="box-none" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header} onLayout={event => setHeaderHeight(Math.round(event.nativeEvent.layout.height))}>
        <View style={styles.titleRow}>
          {(onReturnToListing || !onOpenListings) && <Pressable accessibilityRole="button"
            accessibilityLabel={onReturnToListing ? 'İlana dön' : 'Zemin Senin’e dön'}
            onPress={onReturnToListing ?? (() => router.canGoBack() ? router.back() : router.replace('/'))}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
            <Feather name="arrow-left" size={20} color={color.ink} aria-hidden />
          </Pressable>}
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.65} style={styles.title}>Çiftlikköy Kampüsü</Text>
          {account}
          {onSignIn && <Pressable accessibilityRole="button" onPress={onSignIn} style={styles.signIn}>
            <Text style={styles.signInText}>{signInLabel}</Text>
          </Pressable>}
        </View>
        <View style={styles.search}>
          <Feather name="search" size={18} color={color.muted} aria-hidden />
          <TextInput
            value={query}
            onChangeText={value => { setQuery(value); setPanel('list') }}
            accessibilityLabel="Tesis ara"
            placeholder="Tesis ara"
            placeholderTextColor={color.muted}
            autoComplete="off"
            returnKeyType="search"
            onSubmitEditing={() => setPanel('list')}
            autoCorrect={false}
            style={styles.input}
          />
          {query !== '' && <Pressable accessibilityRole="button" accessibilityLabel="Aramayı temizle"
            onPress={() => setQuery('')} style={styles.clear}>
            <Feather name="x" size={18} color={color.ink} aria-hidden />
          </Pressable>}
        </View>
        <View accessibilityRole="group" accessibilityLabel="Harita kısayolları" style={styles.shortcuts}>
          <MapShortcut icon="list" label={`Tesisler · ${filtered.length}`} text="Tesisler" expanded={panel === 'list'}
            action={() => { Keyboard.dismiss(); setPanel(panel === 'list' ? null : 'list') }} />
          {onOpenBooking && <MapShortcut icon="calendar" label="Boş saat bul" text="Saat ayırt" action={() => onOpenBooking()} />}
          {onOpenListings && <MapShortcut icon="users" text="Kampüs Ağı" label={teamUnread ? `Kampüs Ağı · ${teamUnread} yeni` : 'Kampüs Ağı'}
            count={teamUnread} action={onOpenListings} />}
        </View>
        {!panel && notice}
      </View>
      {panel && <ScrollView style={styles.panel} keyboardShouldPersistTaps="handled" bounces={false}>
          {panel === 'details' && selected && <View style={styles.detail}>
            <View style={styles.detailHeading}>
              <View style={styles.detailCopy}>
                <Text accessibilityRole="header" maxFontSizeMultiplier={1.65} style={styles.detailTitle}>{selected.name}</Text>
                <Text style={styles.detailDescription}>{selected.description}</Text>
                {selected.approximate && <Text style={styles.routeNote}>Yaklaşık bina konumu</Text>}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Tesis ayrıntısını kapat"
                onPress={() => setPanel(null)}
                style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
                <Feather name="x" color={color.onDark} size={20} accessible={false} />
              </Pressable>
            </View>

            <Text style={styles.originLabel}>Başlangıç noktası</Text>
            <View style={styles.origins} accessibilityRole="radiogroup" accessibilityLabel="Başlangıç noktası" {...radioKeys}>
              {campusLandmarks.map(place => {
                const active = place.id === origin.id
                return <Pressable key={place.id} accessibilityRole="radio" aria-checked={active}
                  onPress={() => {
                    locationRequest.current += 1
                    setLocating(false)
                    setLocationError('')
                    setOrigin(place)
                    if (showRoute) requestCamera('route')
                  }}
                  style={({ pressed }) => [styles.origin, active && styles.originActive, pressed && styles.pressed]}>
                  <Text style={[styles.originText, active && styles.originActiveText]}>{place.name}</Text>
                </Pressable>
              })}
              <Pressable accessibilityRole="radio" accessibilityLabel={locating ? 'Konum alınıyor…' : 'Konumum'}
                aria-checked={origin.id === 'current-location'} aria-busy={locating} aria-disabled={locating}
                disabled={locating} onPress={() => void useCurrentLocation()}
                style={({ pressed }) => [styles.origin, styles.deviceLocation, origin.id === 'current-location' && styles.originActive, pressed && styles.pressed]}>
                <Feather name="crosshair" size={15} color={origin.id === 'current-location' ? color.ink : color.onDark} accessible={false} />
                <Text style={[styles.originText, origin.id === 'current-location' && styles.originActiveText]}>{locating ? 'Konum alınıyor…' : 'Konumum'}</Text>
              </Pressable>
            </View>
            {locationError !== '' && <Text accessibilityRole="alert" style={styles.routeNote}>{locationError}</Text>}

            {showRoute && <View accessibilityLiveRegion="polite" style={styles.routeSummary}>
              {route ? <>
                <Text style={styles.routeMetrics}>{distanceLabel(route.distance)} · yaklaşık {route.minutes} dk</Text>
                {(route.approachDistance >= 25 || route.departureDistance >= 25) && <Text style={styles.routeNote}>
                  {[
                    route.departureDistance >= 25 ? `Yola kuş uçuşu ${route.departureDistance} m` : null,
                    route.approachDistance >= 25 ? `Tesise kuş uçuşu ${route.approachDistance} m` : null,
                  ].filter(Boolean).join(' · ')}.
                </Text>}
              </> : <Text style={styles.routeNote}>Yaya rotası bulunamadı. Başlangıç noktasını değiştir.</Text>}
            </View>}

            <View style={styles.detailActions}>
              <Pressable accessibilityRole="button" accessibilityLabel={route && canUseMap ? 'Rotayı haritada gör' : 'Yaya rotasını göster'}
                onPress={showWalkingRoute}
                style={({ pressed }) => [styles.routeButton, pressed && styles.pressed]}>
                <Feather name="navigation" size={16} color={color.ink} accessible={false} />
                <Text style={styles.routeButtonText}>{route && canUseMap ? 'Rotayı haritada gör' : 'Yaya rotasını göster'}</Text>
              </Pressable>
              <Link href={directionsURL(selected.coordinate)} target="_blank" rel="noopener noreferrer" asChild>
                <Pressable accessibilityRole="link" accessibilityLabel="Tarifi aç, Google Haritalar">
                  {({ pressed }) => <View style={[styles.secondary, pressed && styles.pressed]}>
                    <Feather name="external-link" size={16} color={color.onDark} aria-hidden />
                    <Text style={styles.secondaryText}>Tarifi aç</Text>
                  </View>}
                </Pressable>
              </Link>
              {selectedBooking && <MapBookingAction facilityId={selectedBooking}
                open={onOpenBooking && (() => onOpenBooking(selectedBooking))} />}
              {selectedBooking && onOpenFacilityListings && <Pressable accessibilityRole="button"
                onPress={() => onOpenFacilityListings(selectedBooking)}>
                {({ pressed }) => <View style={[styles.secondary, pressed && styles.pressed]}>
                  <Feather name="users" size={16} color={color.onDark} aria-hidden />
                  <Text style={styles.secondaryText}>Bu tesisteki açık ilanlar</Text>
                </View>}
              </Pressable>}
            </View>
          </View>}

          {panel === 'list' && <View style={styles.directory}>
            <View style={styles.directoryHeading}>
              <Text accessibilityRole="header" maxFontSizeMultiplier={1.65} style={styles.directoryTitle}>Spor tesisleri</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Tesis listesini kapat" onPress={() => { Keyboard.dismiss(); setPanel(null) }} style={styles.clear}>
                <Feather name="x" size={20} color={color.ink} aria-hidden />
              </Pressable>
            </View>
            <View style={styles.filters} accessibilityRole="radiogroup" accessibilityLabel="Spor dalına göre filtrele" {...radioKeys}>
              <Filter title="Tümü" grid={gridFilters} active={filter === null} action={() => setFilter(null)} />
              {(Object.keys(sports) as Sport[]).map(sport =>
                <Filter key={sport} title={sports[sport].title} grid={gridFilters} active={filter === sport} action={() => setFilter(sport)} />)}
            </View>
            <View style={styles.facilityList}>
              {filtered.length === 0 && <View style={styles.empty}>
                <Text accessibilityLiveRegion="polite" style={styles.emptyText}>Bu aramayla eşleşen tesis yok.</Text>
                <Pressable accessibilityRole="button" onPress={() => { setQuery(''); setFilter(null) }} style={styles.emptyReset}>
                  <Text style={styles.creditText}>Tüm tesisleri göster</Text>
                </Pressable>
              </View>}
              {filtered.map(place => {
                const active = place.id === selected?.id
                const bookable = onOpenBooking && bookingLinks?.find(link => link.map_key === place.id)?.facility_id
                return <View key={place.id} style={[styles.facility, active && styles.facilityActive]}>
                  <Pressable accessibilityRole="button" aria-expanded={active} accessibilityLabel={place.name + ', haritada göster'}
                    onPress={() => chooseFromList(place)} style={({ pressed }) => [styles.facilityMain, pressed && styles.pressed]}>
                    <View style={styles.facilityIcon}>
                      <Feather name={sports[place.category].icon} size={19} color={color.action} aria-hidden />
                    </View>
                    <View style={styles.facilityText}>
                      <Text style={styles.facilityName}>{place.name}</Text>
                      <Text style={styles.facilityMeta}>{sports[place.category].title}{bookable ? '' : ' · Rezervasyon yok'}</Text>
                    </View>
                  </Pressable>
                  {bookable && <Pressable accessibilityRole="button" accessibilityLabel={place.name + ', boş saatler'}
                    onPress={() => { Keyboard.dismiss(); onOpenBooking(bookable) }}
                    style={({ pressed }) => [styles.facilityHours, pressed && styles.pressed]}>
                    <Text style={styles.facilityHoursText}>Saatler</Text>
                  </Pressable>}
                </View>
              })}
            </View>
            <Link href={facilityGuide} target="_blank" rel="noopener noreferrer" asChild>
              <Pressable accessibilityRole="link" accessibilityLabel="Üniversitenin tesis rehberi">
                {({ pressed }) => <View style={[styles.officialGuide, pressed && styles.pressed]}>
                  <Text style={styles.creditText}>Üniversitenin tesis rehberi</Text>
                  <Feather name="external-link" size={15} color={color.action} aria-hidden />
                </View>}
              </Pressable>
            </Link>
          </View>}
      </ScrollView>}
    </KeyboardAvoidingView>
    {selectedPartner && !panel && <View style={styles.mapSelection}
      onLayout={event => setSelectionHeight(Math.ceil(event.nativeEvent.layout.height))}>
      <View style={styles.mapSelectionCopy}>
        <Text style={styles.mapSelectionName}>{selectedPartner.name}</Text>
        <Text style={styles.mapSelectionNote}>{selectedOffer?.title ?? selectedPartner.address}</Text>
        {selectedOffer && sponsored(selectedOffer) &&
          <Text style={styles.mapSelectionNote}>Sponsorlu</Text>}
      </View>
      {onOpenOffer && <Pressable accessibilityRole="button" onPress={() => onOpenOffer(selectedOffer?.id ?? selectedPartner.id)} style={styles.quickRoute}>
        <Text style={styles.quickRouteText}>{selectedOffer ? 'Fırsatı gör' : 'İşletmeyi gör'}</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="Fırsat seçimini temizle" onPress={clearSelection} style={styles.dockClose}>
        <Feather name="x" size={18} color={color.action} aria-hidden />
      </Pressable>
    </View>}
    {selected && !panel && <View style={[styles.mapSelection, styles.facilitySelection]}
      onLayout={event => setSelectionHeight(Math.ceil(event.nativeEvent.layout.height))}>
      <View style={styles.selectionRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={selected.name + ', rota seçenekleri'}
          accessibilityHint="Başlangıç noktasını ve rota seçeneklerini açar"
          onPress={() => setPanel('details')} style={({ pressed }) => [styles.mapSelectionCopy, pressed && styles.pressed]}>
          <Text style={styles.mapSelectionName}>{selected.name}</Text>
          {route && <Text style={styles.mapSelectionNote}>{distanceLabel(route.distance)} · {route.minutes} dk yaya</Text>}
        </Pressable>
        {selectedBooking && <MapBookingAction compact facilityId={selectedBooking}
          open={onOpenBooking && (() => onOpenBooking(selectedBooking))} />}
        <Pressable accessibilityRole="button" accessibilityLabel={route ? 'Ayrıntılar' : 'Rotayı göster'}
          accessibilityHint={route ? 'Rota ayrıntılarını açar' : undefined}
          onPress={route ? () => setPanel('details') : showWalkingRoute}
          style={({ pressed }) => [styles.quickRoute, selectedBooking && styles.secondaryRoute, pressed && styles.pressed]}>
          <Feather name={route ? 'sliders' : 'navigation'} color={color.ink} size={18} aria-hidden />
          {!route && !selectedBooking && <Text style={styles.quickRouteText}>Rota</Text>}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Tesis seçimini temizle" onPress={clearSelection} style={styles.dockClose}>
          <Feather name="x" size={18} color={color.action} aria-hidden />
        </Pressable>
      </View>
      {availability && <View style={styles.availability}>
        <Feather name="clock" size={14} color={color.action} aria-hidden />
        <Text style={styles.availabilityText}>{availability}</Text>
      </View>}
    </View>}
  </View>
}

function MapBookingAction({ facilityId, open, compact }: { facilityId: string; open?: () => void; compact?: boolean }) {
  const label = compact ? 'Saatler' : 'Pilot rezervasyonu'
  const action = <Pressable accessibilityRole={open ? 'button' : 'link'} accessibilityLabel={label} onPress={open}>
    {({ pressed }) => compact
      ? <View style={[styles.quickRoute, pressed && styles.pressed]}>
        <Feather name="calendar" size={16} color={color.ink} aria-hidden />
        <Text style={styles.quickRouteText}>{label}</Text>
      </View>
      : <View style={[styles.secondary, pressed && styles.pressed]}>
        <Text style={styles.secondaryText}>{label}</Text>
        <Feather name="arrow-right" size={16} color={color.onDark} aria-hidden />
      </View>}
  </Pressable>
  if (open) return action
  return <Link href={{ pathname: '/', params: { facility: facilityId } }} dismissTo asChild>{action}</Link>
}

function MapShortcut({ label, text, icon, expanded, count = 0, action }: {
  label: string; text: string; icon: Icon; expanded?: boolean; count?: number; action: () => void
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} aria-expanded={expanded} onPress={action}
    style={({ pressed }) => [styles.shortcut, expanded && styles.shortcutActive, pressed && styles.pressed]}>
    <View style={styles.shortcutIcon} aria-hidden>
      <Feather name={icon} size={21} color={expanded ? color.surface : color.action} />
      {count > 0 && <Text style={styles.shortcutBadge}>{count > 99 ? '99+' : count}</Text>}
    </View>
    <Text style={[styles.shortcutText, expanded && styles.shortcutTextActive]} numberOfLines={1} aria-hidden>{text}</Text>
  </Pressable>
}

function MapTool({ icon, label, action }: { icon: Icon; label: string; action: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={action}
    style={({ pressed }) => [styles.mapTool, pressed && styles.pressed]}>
    <Feather name={icon} color={color.surface} size={18} accessible={false} />
  </Pressable>
}

function Filter({ title, grid, active, action }: { title: string; grid: boolean; active: boolean; action: () => void }) {
  return <Pressable accessibilityRole="radio" aria-checked={active} onPress={action}
    style={({ pressed }) => [styles.filter, grid && styles.gridFilter, active && styles.filterActive, pressed && styles.pressed]}>
    <Text style={[styles.filterText, active && styles.filterActiveText]}>{title}</Text>
  </Pressable>
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#173029' },
  mapLayer: { ...StyleSheet.absoluteFill },
  workspace: { ...StyleSheet.absoluteFill, width: '100%', maxWidth: 440, padding: 10, gap: 8 },
  header: { backgroundColor: color.paper, borderRadius: 13, padding: 10, gap: 7 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 33 },
  title: { flex: 1, color: color.ink, fontFamily: displayFont, fontSize: 30, letterSpacing: -.3 },
  signIn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  back: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  shortcuts: { flexDirection: 'row', gap: 5 },
  shortcut: { flex: 1, minWidth: 44, minHeight: 56, maxWidth: 140, alignItems: 'center', justifyContent: 'center', gap: 1, paddingVertical: 5, borderRadius: 7, backgroundColor: color.tint, userSelect: 'none' },
  shortcutText: { color: color.action, fontSize: 13, fontWeight: '700' },
  shortcutTextActive: { color: color.surface },
  shortcutActive: { backgroundColor: color.forest },
  shortcutIcon: { width: 32, minHeight: 26, alignItems: 'center', justifyContent: 'center' },
  shortcutBadge: { position: 'absolute', left: 24, top: -2, borderRadius: 9, minWidth: 16, paddingHorizontal: 3, textAlign: 'center', backgroundColor: color.forest, color: color.surface, fontSize: 10, fontWeight: '800' },
  signInText: { flexShrink: 1, color: color.action, fontWeight: '800', fontSize: 12, textAlign: 'center' },
  panel: { flexGrow: 0, flexShrink: 1, borderRadius: 13, backgroundColor: color.paper },
  mapSelection: { position: 'absolute', left: 10, right: 10, bottom: 43, maxWidth: 420, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: color.paper, borderRadius: 10, paddingVertical: 5, paddingHorizontal: 8 },
  facilitySelection: { flexDirection: 'column', alignItems: 'stretch', gap: 2 },
  selectionRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  availability: { paddingTop: 5, paddingBottom: 4, borderTopWidth: 1, borderColor: color.line, flexDirection: 'row', alignItems: 'center', gap: 6 },
  availabilityText: { flexShrink: 1, color: color.action, fontSize: 12, fontWeight: '700' },
  mapSelectionCopy: { flex: 1, minWidth: 0, paddingVertical: 5, minHeight: 44, justifyContent: 'center', gap: 2 },
  quickRoute: { minWidth: 44, minHeight: 44, flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 7, backgroundColor: color.accent },
  secondaryRoute: { paddingHorizontal: 0, backgroundColor: color.tint },
  quickRouteText: { color: color.ink, fontSize: 13, fontWeight: '800', flexShrink: 1 },
  mapSelectionName: { color: color.ink, fontSize: 15, fontWeight: '800' },
  mapSelectionNote: { color: color.action, fontSize: 12, fontWeight: '700' },
  dockClose: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  legend: { position: 'absolute', bottom: 112, left: 10, flexDirection: 'row', gap: 10, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, backgroundColor: color.forest },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendFacility: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.accent, borderWidth: 1.5, borderColor: color.forest, outlineWidth: 1, outlineColor: color.accent },
  legendOffer: { width: 9, height: 9, backgroundColor: color.offerMarker, transform: [{ rotate: '45deg' }] },
  legendText: { color: color.onDark, fontSize: 13, fontWeight: '700' },
  mapModes: { position: 'absolute', bottom: 56, left: 10, flexDirection: 'row', backgroundColor: color.forest, borderRadius: 9, padding: 2, gap: 2 },
  mode: { minWidth: 46, minHeight: 46, borderRadius: 7, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 6 },
  activeMode: { backgroundColor: color.accent },
  modeText: { color: color.onDark, fontSize: 13, fontWeight: '800' },
  activeModeText: { color: color.ink },
  disabled: { opacity: .43 },
  mapTools: { position: 'absolute', right: 10, bottom: 12, gap: 6, borderRadius: 9, backgroundColor: color.forest, padding: 2 },
  mapTool: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  attribution: { position: 'absolute', bottom: 0, left: 0, minHeight: 44, justifyContent: 'flex-end', alignItems: 'flex-start', paddingHorizontal: 8, paddingBottom: 6 },
  attributionText: { color: color.surface, backgroundColor: color.forest, fontSize: 11, padding: 4, borderRadius: 3 },
  mapNotice: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 35, backgroundColor: '#173029' },
  mapNoticeText: { color: color.onDark, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  retry: { alignItems: 'center', justifyContent: 'center', borderRadius: 7, backgroundColor: color.accent, minHeight: 48, paddingHorizontal: 12 },
  retryText: { color: color.ink, fontWeight: '800' },
  terrainCredit: { position: 'absolute', bottom: 0, left: 126, minHeight: 44, justifyContent: 'flex-end', paddingBottom: 6 },
  creditText: { color: color.action, fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' },
  directory: { padding: 12, gap: 11 },
  directoryHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  directoryTitle: { color: color.ink, fontFamily: displayFont, fontSize: 31, flexShrink: 1 },
  search: { minHeight: 49, alignItems: 'center', flexDirection: 'row', gap: 9, paddingLeft: 12, backgroundColor: color.surface, borderColor: color.field, borderWidth: 1, borderRadius: 8 },
  input: { flex: 1, color: color.ink, fontSize: 16, letterSpacing: 0, minWidth: 0, minHeight: 47, paddingRight: 7 },
  clear: { minWidth: 46, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  filter: { backgroundColor: color.paper, borderColor: color.line, borderWidth: 1, borderRadius: 6, minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  gridFilter: { flexBasis: '31%', flexGrow: 1, alignItems: 'center' },
  filterActive: { backgroundColor: color.forest, borderColor: color.forest },
  filterText: { fontSize: 13, color: color.action, fontWeight: '700' },
  filterActiveText: { color: color.surface },
  facilityList: { borderTopWidth: 1, borderColor: color.line },
  facility: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 4, borderBottomWidth: 1, borderColor: color.line },
  facilityMain: { flex: 1, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 9, paddingHorizontal: 7 },
  facilityMeta: { color: color.muted, fontSize: 13 },
  facilityHours: { minHeight: 44, minWidth: 76, borderRadius: 22, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: color.action },
  facilityHoursText: { color: color.surface, fontSize: 14, fontWeight: '800' },
  facilityActive: { backgroundColor: color.tint },
  facilityIcon: { width: 35, height: 35, alignItems: 'center', justifyContent: 'center', backgroundColor: color.tint, borderRadius: 8 },
  facilityText: { flex: 1, gap: 2 },
  facilityName: { color: color.ink, fontSize: 15, fontWeight: '800' },
  officialGuide: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 4 },
  empty: { paddingTop: 14, paddingHorizontal: 5 },
  emptyText: { color: color.muted, fontSize: 15 },
  emptyReset: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  detail: { borderRadius: 12, backgroundColor: color.forest, padding: 15, gap: 11 },
  detailHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 2 },
  detailCopy: { flex: 1, gap: 3 },
  detailTitle: { color: color.surface, fontFamily: displayFont, fontSize: 32 },
  detailDescription: { color: color.onDark, fontSize: 14, lineHeight: 19 },
  close: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', marginTop: -5, marginRight: -6 },
  originLabel: { color: color.onDark, fontSize: 12, fontWeight: '700', marginTop: 5 },
  origins: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  origin: { minHeight: 46, justifyContent: 'center', borderWidth: 1, borderColor: '#769184', borderRadius: 7, paddingHorizontal: 8 },
  deviceLocation: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  originActive: { backgroundColor: color.surface, borderColor: color.surface },
  originText: { color: color.onDark, fontSize: 12, fontWeight: '700' },
  originActiveText: { color: color.ink },
  routeSummary: { borderTopWidth: 1, borderColor: '#4f6d60', paddingTop: 9, gap: 5 },
  routeMetrics: { color: color.accent, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  routeNote: { color: color.onDark, fontSize: 13, lineHeight: 18 },
  detailActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 6 },
  routeButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', width: '100%', borderRadius: 8, paddingHorizontal: 11, paddingVertical: 8, gap: 8, backgroundColor: color.accent, minHeight: 49 },
  routeButtonText: { color: color.ink, fontSize: 13, fontWeight: '800' },
  secondary: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 48, paddingHorizontal: 6 },
  secondaryText: { color: color.onDark, fontWeight: '700', fontSize: 13 },
  pressed: { opacity: .7 },
})
