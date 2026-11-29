import { readFile, writeFile } from 'node:fs/promises'

const source = process.argv[2]
if (!source) {
  throw new Error('Usage: npm run campus:data -- /path/to/ciftlikkoy-osm.json')
}

const snapshot = JSON.parse(await readFile(source, 'utf8'))
const bounds = [[34.5160966, 36.7793993], [34.5406134, 36.7932731]]
const extent = [[34.5148, 36.7782], [34.542, 36.7942]]
const nodes = new Map(snapshot.elements.filter(element => element.type === 'node').map(node => [
  node.id, [Number(node.lon.toFixed(6)), Number(node.lat.toFixed(6))],
]))
const ways = new Map(snapshot.elements.filter(element => element.type === 'way').map(way => [way.id, way]))

function points(way) {
  const coordinates = way?.nodes.map(id => nodes.get(id))
  return coordinates?.every(Boolean) ? coordinates : []
}

function ring(way) {
  const coordinates = points(way)
  return coordinates.length >= 4 && way.nodes[0] === way.nodes.at(-1) ? coordinates : []
}

function center(coordinates) {
  if (coordinates.length === 0) throw new Error('Expected a mapped polygon')
  return [0, 1].map(axis => Number((
    (Math.min(...coordinates.map(p => p[axis])) + Math.max(...coordinates.map(p => p[axis]))) / 2
  ).toFixed(6)))
}

function inExtent([longitude, latitude]) {
  return longitude >= extent[0][0] && longitude <= extent[1][0] &&
    latitude >= extent[0][1] && latitude <= extent[1][1]
}

function feature(type, coordinates, properties) {
  return { type: 'Feature', geometry: { type, coordinates }, properties }
}

function collection(features) {
  return { type: 'FeatureCollection', features }
}

function place(id, name, category, description, osmIds, approximate = false) {
  const polygons = osmIds.map(osmId => ring(ways.get(osmId)))
  if (polygons.some(polygon => polygon.length === 0)) throw new Error(`Missing OSM geometry for ${name}`)
  return { id, name, category, description, osmIds, approximate, coordinate: center(polygons.flat()) }
}

const facilities = [
  place('stadium', 'Mersin Üniversitesi Stadyumu', 'running', 'Atletizm pisti ve futbol sahası', [254822502]),
  place('vadi-football', 'Vadi Halı Saha', 'football', 'Açık sentetik çim futbol sahası', [744597202]),
  place('vadi-tennis', 'Vadi Tenis Kortları', 'tennis', 'Altı açık toprak kort', [1564740091, 1564740092, 1564740093, 1564740094, 1564740095, 1564740096]),
  place('indoor-pool', 'Kapalı Yüzme Havuzu', 'swimming', 'Yarı olimpik kapalı havuz', [744597193], true),
  place('south-basketball', 'Güney Basketbol Sahası', 'basketball', 'Açık basketbol sahası', [744597215]),
  place('south-tennis', 'Güney Tenis Kortu', 'tennis', 'Açık tenis kortu', [744597216]),
  place('north-basketball', 'Kuzey Basketbol Sahası', 'basketball', 'Açık basketbol sahası', [744597161]),
]

const landmarks = [
  place('rectorate', 'Rektörlük', 'landmark', '', [254822517]),
  place('dining-hall', 'Merkezi Yemekhane', 'landmark', '', [254822518]),
  place('engineering', 'Mühendislik Fakültesi', 'landmark', '', [409121558]),
]

const boundary = ring(ways.get(254993254))
if (boundary.length === 0) throw new Error('Campus boundary 254993254 is missing')
const map = [feature('Polygon', [boundary], { kind: 'campus' })]
const supportedRoads = new Set(['secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified',
  'residential', 'service', 'living_street', 'pedestrian', 'footway', 'steps', 'track', 'path', 'cycleway'])
const paths = new Set(['path', 'footway', 'pedestrian', 'track', 'steps', 'cycleway'])
const majorRoads = new Set(['secondary', 'secondary_link', 'tertiary', 'tertiary_link'])
const restricted = new Set(['no', 'private', 'customers', 'permit', 'delivery'])
const walkable = new Set(['yes', 'designated', 'permissive', 'official'])
const barriers = new Set(['wall', 'fence', 'hedge', 'retaining_wall', 'block'])
const blockedNodes = new Set(snapshot.elements.filter(element => {
  if (element.type !== 'node' || !element.tags) return false
  const { foot, access, barrier, locked } = element.tags
  return restricted.has(foot) || (!walkable.has(foot) &&
    (restricted.has(access) || barriers.has(barrier) || locked === 'yes'))
}).map(node => node.id))
const routeCoordinates = []
const routeEdges = []
const indices = new Map()
const edgeKeys = new Set()

function nodeIndex(id) {
  if (!indices.has(id)) {
    indices.set(id, routeCoordinates.length)
    routeCoordinates.push(nodes.get(id))
  }
  return indices.get(id)
}

for (const way of [...ways.values()].sort((a, b) => a.id - b.id)) {
  const tags = way.tags ?? {}
  const coordinates = points(way)
  if (!coordinates.some(inExtent)) continue
  const polygon = ring(way)

  if (polygon.length && tags.building && tags.building !== 'no') {
    const explicit = /^([0-9.]+)\s*(?:m)?$/.exec(tags.height ?? '')
    const height = Number(explicit?.[1]) || Number(tags['building:levels']) * 3 || 8
    map.push(feature('Polygon', [polygon], { kind: 'building', height: Math.min(Math.max(height, 2), 80) }))
  } else if (polygon.length && (tags.natural === 'water' || tags.waterway === 'riverbank')) {
    map.push(feature('Polygon', [polygon], { kind: 'water' }))
  } else if (polygon.length && (['wood', 'scrub'].includes(tags.natural) ||
    ['grass', 'forest', 'meadow', 'orchard', 'recreation_ground'].includes(tags.landuse) || tags.leisure === 'park')) {
    map.push(feature('Polygon', [polygon], { kind: 'green' }))
  }

  if (polygon.length && ['stadium', 'pitch', 'track'].includes(tags.leisure)) {
    const kind = tags.leisure === 'track' ? 'track' : tags.leisure === 'stadium' ? 'stadium' : 'pitch'
    map.push(feature('Polygon', [polygon], { kind, sport: tags.sport ?? '' }))
  }

  if (!supportedRoads.has(tags.highway) || coordinates.length < 2 || tags.indoor === 'yes') continue
  const kind = paths.has(tags.highway) ? 'path' : majorRoads.has(tags.highway) ? 'main-road' : 'road'
  map.push(feature('LineString', coordinates, { kind }))

  if (restricted.has(tags.foot) || tags.motorroad === 'yes' ||
    ((!walkable.has(tags.foot)) && (restricted.has(tags.access) || tags.highway === 'cycleway'))) continue
  const walkingFactor = kind === 'path' ? (tags.highway === 'steps' ? 1.25 : 1) : kind === 'main-road' ? 1.35 : 1.12
  for (let i = 1; i < way.nodes.length; i += 1) {
    const first = way.nodes[i - 1]
    const second = way.nodes[i]
    if (first === second || blockedNodes.has(first) || blockedNodes.has(second) ||
      !inExtent(coordinates[i - 1]) || !inExtent(coordinates[i])) continue
    const a = nodeIndex(first)
    const b = nodeIndex(second)
    const key = a < b ? `${a}:${b}` : `${b}:${a}`
    if (edgeKeys.has(key)) continue
    edgeKeys.add(key)
    routeEdges.push([a, b, walkingFactor])
  }
}

const data = {
  bounds,
  extent,
  facilities,
  landmarks,
  map: collection(map),
  graph: { coordinates: routeCoordinates, edges: routeEdges },
}
await writeFile(new URL('../apps/mobile/campus/campus-data.json', import.meta.url), JSON.stringify(data) + '\n')
console.log(`Campus data saved: ${map.length} map features, ${routeEdges.length} walking segments`)
