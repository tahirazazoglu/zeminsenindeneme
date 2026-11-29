import data from './campus-data.json' with { type: 'json' }

export type Coordinate = [longitude: number, latitude: number]
export type Sport = 'running' | 'football' | 'tennis' | 'basketball' | 'swimming'
export type RouteOrigin = {
  id: string
  name: string
  coordinate: Coordinate
}
export type CampusFacility = RouteOrigin & { category: Sport; description: string; approximate: boolean }

export const campusFacilities: CampusFacility[] = data.facilities.map(place => ({
  ...place, category: place.category as Sport, coordinate: place.coordinate as Coordinate,
}))
export const campusLandmarks: RouteOrigin[] = data.landmarks.map(place => ({ ...place, coordinate: place.coordinate as Coordinate }))

export function inCampusCoverage([longitude, latitude]: Coordinate) {
  const [southwest, northeast] = data.extent
  return longitude >= southwest[0] && longitude <= northeast[0] && latitude >= southwest[1] && latitude <= northeast[1]
}

const coordinates = data.graph.coordinates as Coordinate[]
const longitudeMetres = 111_195 * Math.cos(36.786 * Math.PI / 180)
const latitudeMetres = 111_195

function metres(a: Coordinate, b: Coordinate) {
  return Math.hypot((a[0] - b[0]) * longitudeMetres, (a[1] - b[1]) * latitudeMetres)
}

type Edge = { a: number; b: number; length: number; factor: number }
type Link = { to: number; cost: number }

const graph: Link[][] = coordinates.map(() => [])
const edges: Edge[] = data.graph.edges.map(([a, b, factor]) => {
  const length = metres(coordinates[a], coordinates[b])
  graph[a].push({ to: b, cost: length * factor })
  graph[b].push({ to: a, cost: length * factor })
  return { a, b, length, factor }
})

const components = new Int32Array(coordinates.length).fill(-1)
for (let root = 0; root < coordinates.length; root += 1) {
  if (components[root] !== -1) continue
  const queue = [root]
  components[root] = root
  for (let index = 0; index < queue.length; index += 1) {
    for (const { to } of graph[queue[index]]) {
      if (components[to] !== -1) continue
      components[to] = root
      queue.push(to)
    }
  }
}

type Snap = { edge: Edge; coordinate: Coordinate; fraction: number; distance: number }
const maximumSnapDistance = 150

function nearestLinks(target: Coordinate) {
  const results = new Map<number, Snap>()
  for (const edge of edges) {
    if (edge.length === 0) continue
    const a = coordinates[edge.a]
    const b = coordinates[edge.b]
    const dx = (b[0] - a[0]) * longitudeMetres
    const dy = (b[1] - a[1]) * latitudeMetres
    const along = ((target[0] - a[0]) * longitudeMetres * dx + (target[1] - a[1]) * latitudeMetres * dy)
      / edge.length ** 2
    const fraction = Math.min(1, Math.max(0, along))
    const coordinate: Coordinate = [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]
    const distance = metres(target, coordinate)
    const component = components[edge.a]
    if (distance > maximumSnapDistance || distance >= (results.get(component)?.distance ?? Infinity)) continue
    results.set(component, { edge, coordinate, fraction, distance })
  }
  return results
}

function connectedSnaps(origin: Coordinate, destination: Coordinate) {
  const starts = nearestLinks(origin)
  const ends = nearestLinks(destination)
  let bestDistance = Infinity
  let best: { start: Snap; end: Snap } | null = null
  for (const [component, start] of starts) {
    const end = ends.get(component)
    if (!end || start.distance + end.distance >= bestDistance) continue
    bestDistance = start.distance + end.distance
    best = { start, end }
  }
  return best
}

export type CampusRoute = {
  coordinates: Coordinate[]
  distance: number
  minutes: number
  approachDistance: number
  departureDistance: number
}

export function findCampusRoute(origin: Coordinate, destination: Coordinate): CampusRoute | null {
  const snaps = connectedSnaps(origin, destination)
  if (!snaps) return null
  const { start, end } = snaps
  const startCost = start.edge.length * start.edge.factor
  const endCost = end.edge.length * end.edge.factor
  const distance = new Float64Array(coordinates.length).fill(Infinity)
  const previous = new Int32Array(coordinates.length).fill(-1)
  distance[start.edge.a] = start.fraction * startCost
  distance[start.edge.b] = (1 - start.fraction) * startCost
  const frontier = new Set([start.edge.a, start.edge.b])

  // When both projections are on the same segment, keep the direct segment unless the graph beats it.
  let cost = start.edge === end.edge ? Math.abs(start.fraction - end.fraction) * startCost : Infinity
  let last = -1
  while (frontier.size > 0) {
    let current = -1
    let currentCost = Infinity
    for (const vertex of frontier) {
      if (distance[vertex] >= currentCost) continue
      current = vertex
      currentCost = distance[vertex]
    }
    if (currentCost >= cost) break
    frontier.delete(current)

    const finish = current === end.edge.a ? end.fraction * endCost
      : current === end.edge.b ? (1 - end.fraction) * endCost : Infinity
    if (currentCost + finish < cost) {
      cost = currentCost + finish
      last = current
    }

    for (const { to, cost: linkCost } of graph[current]) {
      const nextCost = currentCost + linkCost
      if (nextCost >= distance[to]) continue
      distance[to] = nextCost
      previous[to] = current
      frontier.add(to)
    }
  }
  if (!Number.isFinite(cost)) return null

  const route = [end.coordinate]
  for (let vertex = last; vertex !== -1; vertex = previous[vertex]) route.push(coordinates[vertex])
  route.push(start.coordinate)
  route.reverse()
  const length = route.slice(1).reduce((sum, point, index) => sum + metres(route[index], point), 0)

  return {
    coordinates: route,
    distance: Math.round(length),
    minutes: Math.max(1, Math.ceil(length / 75)),
    approachDistance: Math.round(end.distance),
    departureDistance: Math.round(start.distance),
  }
}
