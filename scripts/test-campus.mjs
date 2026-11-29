import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { campusFacilities, campusLandmarks, findCampusRoute, inCampusCoverage } from '../apps/mobile/campus/campus-routes.ts'
import data from '../apps/mobile/campus/campus-data.json' with { type: 'json' }

const { graph, map } = data
const same = (a, b) => a[0] === b[0] && a[1] === b[1]
const edges = graph.edges.map(([a, b]) => [graph.coordinates[a], graph.coordinates[b]])

function onSegment(point, a, b) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lengthSquared = dx ** 2 + dy ** 2
  if (lengthSquared === 0) return same(point, a)
  const offsetX = point[0] - a[0]
  const offsetY = point[1] - a[1]
  const fraction = (offsetX * dx + offsetY * dy) / lengthSquared
  return fraction >= -1e-8 && fraction <= 1 + 1e-8 && Math.abs(dx * offsetY - dy * offsetX) < 1e-14
}

assert.ok(map.features.some(feature => feature.properties.kind === 'campus'))
assert.ok(map.features.some(feature => feature.properties.kind === 'building' && feature.properties.height > 0))
assert.equal(new Set(campusFacilities.map(facility => facility.id)).size, campusFacilities.length)
assert.ok(campusLandmarks.length >= 3 && campusFacilities.length >= 7)

const migration = await readFile(new URL('../supabase/migrations/20261129000100_campus_facility_links.sql', import.meta.url), 'utf8')
const allowed = migration.match(/check \(campus_map_key in \(([^)]+)\)\)/)?.[1]
assert.ok(allowed, 'The database must restrict links to known map points')
const mapKeys = Array.from(allowed.matchAll(/'([^']+)'/g), match => match[1])
assert.deepEqual(mapKeys.sort(), campusFacilities.map(facility => facility.id).sort())


let checked = 0
for (const origin of campusLandmarks) {
  assert.ok(inCampusCoverage(origin.coordinate), origin.name)
  for (const destination of campusFacilities) {
    assert.ok(inCampusCoverage(destination.coordinate), destination.name)
    const route = findCampusRoute(origin.coordinate, destination.coordinate)
    assert.ok(route, `${origin.name} → ${destination.name}`)
    assert.ok(route.distance > 0 && route.minutes > 0, 'Distance and duration should be positive')
    for (let i = 1; i < route.coordinates.length; i += 1) {
      const first = route.coordinates[i - 1]
      const second = route.coordinates[i]
      assert.ok(edges.some(([a, b]) => onSegment(first, a, b) && onSegment(second, a, b)),
        'The route must stay on mapped walking segments')
    }
    checked += 1
  }
}

const outside = [34.49, 36.74]
assert.equal(inCampusCoverage(outside), false)
assert.equal(findCampusRoute(outside, campusFacilities[0].coordinate), null)
console.log(`${checked} kampüs rotası, yol ağı ve kapsama sınırı doğrulandı.`)
