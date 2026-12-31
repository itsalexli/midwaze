import { distanceMeters, pointInPolygon, type LatLng, type SearchArea } from './geo'

/**
 * Finds places inside the search area. The browser sends the area and the
 * categories to /api/places, which queries OpenStreetMap through the Overpass
 * API (see api/places.ts) and returns the raw results to parse here.
 */

export type CategoryId = 'restaurant' | 'cafe' | 'fun'

export interface Category {
  id: CategoryId
  label: string
  /** Shown under a place's name when it has no cuisine listed. */
  one: string
}

export const CATEGORIES: Category[] = [
  { id: 'restaurant', one: 'Restaurant', label: 'Restaurants' },
  { id: 'cafe', one: 'Café', label: 'Cafés' },
  { id: 'fun', one: 'Thing to do', label: 'Things to do' },
]

export interface Place {
  id: string
  name: string
  category: CategoryId
  location: LatLng
  distanceM: number // from the midpoint
  address?: string
  cuisine?: string
  openingHours?: string
  website?: string
  osmUrl: string
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation'
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}

function categorize(tags: Record<string, string>): CategoryId | null {
  const { amenity, leisure, tourism } = tags
  if (amenity === 'restaurant') return 'restaurant'
  if (amenity === 'cafe') return 'cafe'
  if (
    ['cinema', 'theatre', 'arts_centre'].includes(amenity) ||
    ['bowling_alley', 'escape_game', 'amusement_arcade', 'miniature_golf'].includes(leisure) ||
    ['museum', 'gallery'].includes(tourism)
  )
    return 'fun'
  return null
}

function prettify(value?: string): string | undefined {
  if (!value) return undefined
  return value
    .split(';')
    .map((v) => v.trim().replace(/_/g, ' '))
    .filter(Boolean)
    .map((v) => v[0].toUpperCase() + v.slice(1))
    .join(', ')
}

export function parsePlaces(elements: OverpassElement[], midpoint: LatLng, area: SearchArea): Place[] {
  const places: Place[] = []
  const seen = new Set<string>()
  for (const el of elements) {
    const tags = el.tags ?? {}
    const lat = el.lat ?? el.center?.lat
    const lng = el.lon ?? el.center?.lon
    if (lat === undefined || lng === undefined || !tags.name) continue
    const category = categorize(tags)
    if (!category) continue
    const location = { lat, lng }
    // Ways and relations are matched by any part touching the area; keep only
    // those whose centre is actually inside the shape.
    if (area.kind === 'polygon' && !pointInPolygon(location, area.ring)) continue
    // The same business is sometimes mapped twice (a node and a building).
    const dedupeKey = `${tags.name.toLowerCase()}|${lat.toFixed(3)}|${lng.toFixed(3)}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ')
    places.push({
      id: `${el.type}/${el.id}`,
      name: tags.name,
      category,
      location,
      distanceM: distanceMeters(location, midpoint),
      address: [street, tags['addr:city']].filter(Boolean).join(', ') || undefined,
      cuisine: prettify(tags.cuisine),
      openingHours: tags.opening_hours,
      website: tags.website ?? tags['contact:website'],
      osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    })
  }
  return places.sort((a, b) => a.distanceM - b.distanceM)
}

export async function findPlaces(
  area: SearchArea,
  midpoint: LatLng,
  categories: CategoryId[],
  signal?: AbortSignal,
): Promise<Place[]> {
  if (categories.length === 0) return []
  // Rounded so friends looking at the same meetup make identical, cacheable requests.
  const round = (p: LatLng) => ({ lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) })
  const compact =
    area.kind === 'circle'
      ? { kind: 'circle', center: round(area.center), radiusM: Math.round(area.radiusM) }
      : { kind: 'polygon', ring: area.ring.map(round) }
  const params = new URLSearchParams({ area: JSON.stringify(compact), categories: [...categories].sort().join(',') })
  // The public OpenStreetMap servers are sometimes briefly overloaded, so try
  // up to three times before giving up.
  let lastError = 'The places service is busy right now.'
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500 * attempt))
    signal?.throwIfAborted()
    const res = await fetch(`/api/places?${params}`, { signal })
    const data = (await res.json().catch(() => ({}))) as { elements?: OverpassElement[]; error?: string }
    if (res.ok && data.elements) return parsePlaces(data.elements, midpoint, area)
    lastError = data.error ?? lastError
    if (res.status === 400) break // a bad request won't get better by retrying
  }
  throw new Error(lastError)
}
