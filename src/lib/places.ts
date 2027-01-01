import { distanceMeters, pointInPolygon, type LatLng, type SearchArea } from './geo'

/**
 * Finds places inside the search area with the Overpass API (OpenStreetMap).
 *
 * The browser asks the public Overpass servers directly first: they allow it,
 * and they answer people's own browsers far more reliably than they answer
 * cloud servers (which some of them block or rate-limit). If none of them
 * answers, it falls back to this site's /api/places function.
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
  /** 0–1: how well the place is documented in OpenStreetMap (see qualityOf). */
  quality: number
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

/**
 * A rough, free stand-in for popularity: places that people bother to document
 * well (hours, website, cuisine, an encyclopedia entry) tend to be the real,
 * open, worthwhile ones.
 */
export function qualityOf(tags: Record<string, string>): number {
  let q = 0
  if (tags.wikidata || tags.wikipedia) q += 0.35
  if (tags.website || tags['contact:website']) q += 0.2
  if (tags.opening_hours) q += 0.2
  if (tags.cuisine) q += 0.1
  if (tags.phone || tags['contact:phone']) q += 0.1
  if (tags['addr:street']) q += 0.05
  return Math.min(1, q)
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
  const seen = new Map<string, LatLng[]>()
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
    if (area.kind === 'circle' && distanceMeters(location, area.center) > area.radiusM * 1.02) continue
    // The same business is sometimes mapped twice (a point and a building):
    // same name within 60 m counts as one place.
    const key = tags.name.trim().toLowerCase()
    const spots = seen.get(key) ?? []
    if (spots.some((q) => distanceMeters(q, location) < 60)) continue
    seen.set(key, [...spots, location])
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
      quality: qualityOf(tags),
    })
  }
  return places.sort((a, b) => a.distanceM - b.distanceM)
}

/** Kept in sync with FILTERS in api/places.ts. */
const FILTERS: Record<CategoryId, string[]> = {
  restaurant: ['["amenity"="restaurant"]'],
  cafe: ['["amenity"="cafe"]'],
  fun: [
    '["amenity"~"^(cinema|theatre|arts_centre)$"]',
    '["leisure"~"^(bowling_alley|escape_game|amusement_arcade|miniature_golf)$"]',
    '["tourism"~"^(museum|gallery)$"]',
  ],
}

const DIRECT_ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]

const areaFilter = (area: SearchArea) =>
  area.kind === 'circle'
    ? `(around:${Math.round(area.radiusM)},${area.center.lat.toFixed(5)},${area.center.lng.toFixed(5)})`
    : `(poly:"${area.ring.map((p) => `${p.lat.toFixed(5)} ${p.lng.toFixed(5)}`).join(' ')}")`

/**
 * One Overpass query. With `wide`, it returns everything in the search area
 * first, then the extra places in the wider circle, all in a single round trip.
 */
export function buildQuery(area: SearchArea, categories: CategoryId[], wide?: SearchArea): string {
  const set = (a: SearchArea) =>
    [...categories].sort().flatMap((c) => FILTERS[c].map((f) => `nwr${f}["name"]${areaFilter(a)};`)).join('')
  if (!wide) return `[out:json][timeout:25];(${set(area)});out center tags 2000;`
  return `[out:json][timeout:25];(${set(area)})->.a;.a out center tags 2000;(${set(wide)})->.b;(.b; - .a;);out center tags 1000;`
}

/** Asks every public server at once and returns the first proper answer. */
async function askDirect(query: string, signal?: AbortSignal): Promise<OverpassElement[]> {
  const ctrl = new AbortController()
  const stop = () => ctrl.abort()
  signal?.addEventListener('abort', stop)
  const timer = window.setTimeout(stop, 20_000)
  try {
    return await Promise.any(
      DIRECT_ENDPOINTS.map(async (endpoint) => {
        // A form-encoded POST is a "simple" request: no CORS preflight needed.
        const res = await fetch(endpoint, { method: 'POST', body: new URLSearchParams({ data: query }), signal: ctrl.signal })
        const text = await res.text()
        if (!res.ok || !text.trimStart().startsWith('{')) throw new Error(`${endpoint}: ${res.status}`)
        const data = JSON.parse(text) as { elements?: OverpassElement[]; remark?: string }
        if (!data.elements || data.remark?.includes('runtime error')) throw new Error(`${endpoint}: bad answer`)
        return data.elements
      }),
    )
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
    ctrl.abort() // cancel the slower servers
  }
}

async function askServer(
  area: SearchArea,
  categories: CategoryId[],
  wide: SearchArea | undefined,
  signal?: AbortSignal,
): Promise<OverpassElement[]> {
  // Rounded so friends looking at the same meetup make identical, cacheable requests.
  const round = (p: LatLng) => ({ lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5) })
  const compact =
    area.kind === 'circle'
      ? { kind: 'circle', center: round(area.center), radiusM: Math.round(area.radiusM) }
      : { kind: 'polygon', ring: area.ring.map(round) }
  const params = new URLSearchParams({ area: JSON.stringify(compact), categories: [...categories].sort().join(',') })
  if (wide?.kind === 'circle') params.set('widen', String(Math.round(wide.radiusM)))
  const res = await fetch(`/api/places?${params}`, { signal })
  const data = (await res.json().catch(() => ({}))) as { elements?: OverpassElement[]; error?: string }
  if (res.ok && data.elements) return data.elements
  throw new Error(data.error ?? 'The places service is busy right now.')
}

/** Results are kept for a day in the browser, so reopening a meetup is instant. */
const CACHE_MS = 24 * 60 * 60 * 1000
const memory = new Map<string, OverpassElement[]>()
function cached(query: string): OverpassElement[] | undefined {
  if (memory.has(query)) return memory.get(query)
  try {
    const raw = localStorage.getItem(`midway:places:${query}`)
    if (!raw) return undefined
    const { at, elements } = JSON.parse(raw) as { at: number; elements: OverpassElement[] }
    if (Date.now() - at > CACHE_MS) return undefined
    memory.set(query, elements)
    return elements
  } catch {
    return undefined
  }
}
function remember(query: string, elements: OverpassElement[]) {
  memory.set(query, elements)
  try {
    localStorage.setItem(`midway:places:${query}`, JSON.stringify({ at: Date.now(), elements }))
  } catch {
    // Storage full: drop old entries and carry on without saving.
    for (const k of Object.keys(localStorage)) if (k.startsWith('midway:places:')) localStorage.removeItem(k)
  }
}

async function fetchElements(
  area: SearchArea,
  categories: CategoryId[],
  wide: SearchArea | undefined,
  signal?: AbortSignal,
): Promise<OverpassElement[]> {
  const query = buildQuery(area, categories, wide)
  const hit = cached(query)
  if (hit) return hit
  let lastError: unknown
  // Two rounds: every public server directly, then this site's own function.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1200))
    signal?.throwIfAborted()
    try {
      const elements = await askDirect(query, signal)
      remember(query, elements)
      return elements
    } catch (err) {
      signal?.throwIfAborted()
      lastError = err
    }
    try {
      const elements = await askServer(area, categories, wide, signal)
      remember(query, elements)
      return elements
    } catch (err) {
      signal?.throwIfAborted()
      lastError = err
    }
  }
  throw new Error(
    lastError instanceof Error && !(lastError instanceof AggregateError) && lastError.name !== 'TypeError'
      ? lastError.message
      : 'The places service is busy right now. Try again in a minute.',
  )
}

/** Places inside the area, closest to the midpoint first. */
export async function findPlaces(
  area: SearchArea,
  midpoint: LatLng,
  categories: CategoryId[],
  signal?: AbortSignal,
): Promise<Place[]> {
  if (categories.length === 0) return []
  return parsePlaces(await fetchElements(area, categories, undefined, signal), midpoint, area)
}

/**
 * Places in the area; if there are fewer than `min`, the smallest of the
 * `steps` circles around the midpoint that has at least `min` (or the widest).
 * Fetched in one request.
 */
export async function findPlacesOrWiden(
  area: SearchArea,
  midpoint: LatLng,
  categories: CategoryId[],
  min: number,
  steps: number[],
  signal?: AbortSignal,
): Promise<{ area: SearchArea; places: Place[] }> {
  if (categories.length === 0) return { area, places: [] }
  const widest = steps[steps.length - 1]
  const wide: SearchArea | undefined = widest ? { kind: 'circle', center: midpoint, radiusM: widest, reason: 'widened' } : undefined
  const elements = await fetchElements(area, categories, wide, signal)
  const inArea = parsePlaces(elements, midpoint, area)
  if (!wide || inArea.length >= min) return { area, places: inArea }
  const all = parsePlaces(elements, midpoint, wide)
  if (all.length <= inArea.length) return { area, places: inArea }
  const radiusM = steps.find((r) => all.filter((p) => p.distanceM <= r).length >= min) ?? widest
  return {
    area: { kind: 'circle', center: midpoint, radiusM, reason: 'widened' },
    places: all.filter((p) => p.distanceM <= radiusM),
  }
}
