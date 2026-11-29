import campus from './campus-data.json'
import terrain from './terrain-data.json'
import viewer from './viewer.generated.json'
import type { Coordinate } from './campus-routes'

const namespace = 'zemin-campus'

export type MapMode = '2d' | '3d'
export type CameraAction = 'overview' | 'focus' | 'route' | 'perspective' | 'zoom-in' | 'zoom-out'
export type MapState = {
  selected: string | null
  offers: { id: string; name: string; coordinate: Coordinate; sponsored: boolean }[]
  visible: string[]
  route: Coordinate[]
  startName: string
  headerHeight: number
  selectionHeight: number
  mode: MapMode
  camera: { id: number; type: CameraAction }
  reduced: boolean
}

type MapEvent = { type: 'ready'; mode: MapMode } | { type: 'select'; id: string } | { type: 'offer'; id: string } | { type: 'error' } | { type: 'dismiss' }

export type CampusMapProps = {
  state: MapState
  onEvent: (event: MapEvent) => void
  interactive: boolean
}

export function encodeMapState(state: MapState) {
  return JSON.stringify({ namespace, type: 'sync', state })
}

export function readMapEvent(raw: unknown): MapEvent | null {
  if (typeof raw !== 'string' || raw.length > 200) return null
  try {
    const value = JSON.parse(raw)
    if (value?.namespace !== namespace) return null
    if (value.type === 'dismiss') return { type: 'dismiss' }
    if (value.type === 'ready' && (value.mode === '2d' || value.mode === '3d')) return { type: 'ready', mode: value.mode }
    if (value.type === 'offer' && typeof value.id === 'string' && /^[0-9a-f-]{36}$/i.test(value.id)) return { type: 'offer', id: value.id }
    if (value.type === 'select' && campus.facilities.some(place => place.id === value.id)) return { type: 'select', id: value.id }
  } catch {
    // Ignore messages outside the map protocol.
  }
  return null
}

function safeScript(source: string) {
  return source.replace(/<\/script/gi, '<\\/script')
}

const data = JSON.stringify({
  bounds: campus.bounds,
  extent: campus.extent,
  terrain,
  features: campus.map,
  facilities: campus.facilities.map(({ id, name, coordinate }) => ({ id, name, coordinate })),
  landmarks: campus.landmarks.map(({ name, coordinate }) => ({ name, coordinate })),
}).replaceAll('<', '\\u003c')

export const campusMapHTML = [
  '<!doctype html><html lang="tr"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; worker-src blob:; child-src blob:">',
  '<title>Çiftlikköy kampüs haritası</title>',
  '<style>', viewer.css, '</style></head><body>',
  '<main id="map" aria-label="Çiftlikköy kampüs haritası"></main>',
  '<script id="campus-data" type="application/json">', data, '</script>',
  '<script>', safeScript(viewer.vendor), '</script>',
  '<script>', safeScript(viewer.app), '</script>',
  '<script type="text/plain" id="map-engine-license">', safeScript(viewer.license), '</script>',
  '</body></html>',
].join('')
