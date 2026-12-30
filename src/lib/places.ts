import { distanceMeters, pointInPolygon, type LatLng, type SearchArea } from './geo'

/**
 * Finds places inside the search area through the Overpass API, which queries
 * OpenStreetMap data directly. Free, no key.
 */
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]

export type CategoryId = 'restaurant' | 'cafe' | 'fast_food' | 'bar' | 'dessert' | 'park' | 'fun'

export interface Category {
  id: CategoryId
  label: string
  /** Shown under a place's name when it has no cuisine listed. */
  one: string
  emoji: string
  /** Overpass tag filters; a place matching any of them is in the category. */
  filters: string[]
}

export const CATEGORIES: Category[] = [
  { id: 'restaurant', one: 'Restaurant', label: 'Restaurants', emoji: '🍽️', filters: ['["amenity"="restaurant"]'] },
  { id: 'cafe', one: 'Café', label: 'Cafés', emoji: '☕', filters: ['["amenity"="cafe"]'] },
  { id: 'fast_food', one: 'Quick bite', label: 'Quick bites', emoji: '🌮', filters: ['["amenity"~"^(fast_food|food_court)$"]'] },
  { id: 'bar', one: 'Bar', label: 'Bars', emoji: '🍻', filters: ['["amenity"~"^(bar|pub|biergarten)$"]'] },
  {
    id: 'dessert',
    one: 'Dessert',
    label: 'Dessert',
    emoji: '🍦',
    filters: ['["amenity"="ice_cream"]', '["shop"~"^(bakery|pastry|confectionery)$"]'],
  },
  { id: 'park', one: 'Park', label: 'Parks', emoji: '🌳', filters: ['["leisure"="park"]'] },
  {
    id: 'fun',
    one: 'Activity',
    label: 'Things to do',
    emoji: '🎳',
    filters: [
      '["amenity"~"^(cinema|theatre|arts_centre)$"]',
      '["leisure"~"^(bowling_alley|escape_game|amusement_arcade|miniature_golf)$"]',
      '["tourism"~"^(museum|gallery)$"]',
    ],
  },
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

function areaFilter(area: SearchArea): string {
  if (area.kind === 'circle') {
    return `(around:${Math.round(area.radiusM)},${area.center.lat.toFixed(6)},${area.center.lng.toFixed(6)})`
  }
  return `(poly:"${area.ring.map((p) => `${p.lat.toFixed(6)} ${p.lng.toFixed(6)}`).join(' ')}")`
}

export function buildQuery(area: SearchArea, categories: CategoryId[], limit = 400): string {
  const where = areaFilter(area)
  const lines = CATEGORIES.filter((c) => categories.includes(c.id)).flatMap((c) =>
    c.filters.map((f) => `nwr${f}["name"]${where};`),
  )
  return `[out:json][timeout:25];(${lines.join('')});out center tags ${limit};`
}

function categorize(tags: Record<string, string>): CategoryId | null {
  const { amenity, shop, leisure, tourism } = tags
  if (amenity === 'restaurant') return 'restaurant'
  if (amenity === 'cafe') return 'cafe'
  if (amenity === 'fast_food' || amenity === 'food_court') return 'fast_food'
  if (amenity === 'bar' || amenity === 'pub' || amenity === 'biergarten') return 'bar'
  if (amenity === 'ice_cream' || ['bakery', 'pastry', 'confectionery'].includes(shop)) return 'dessert'
  if (leisure === 'park') return 'park'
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
  const body = new URLSearchParams({ data: buildQuery(area, categories) })
  let lastError: unknown
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, { method: 'POST', body, signal })
      if (!res.ok) throw new Error(`Places search failed (${res.status})`)
      const data = (await res.json()) as { elements: OverpassElement[] }
      return parsePlaces(data.elements, midpoint, area)
    } catch (err) {
      if (signal?.aborted) throw err
      lastError = err
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Places search failed')
}
