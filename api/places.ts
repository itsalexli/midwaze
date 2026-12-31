/**
 * GET /api/places?area=<json>&categories=restaurant,cafe,fun
 * Finds restaurants, cafés and things to do inside the search area through
 * the Overpass API (OpenStreetMap). The query is built here from a small,
 * validated request, so this can't be used to run arbitrary Overpass queries.
 * Overpass needs a real User-Agent, which browsers can't set.
 */
// Public Overpass servers come and go, so ask several at once and take the
// first proper answer.
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]
const UA = 'Midway/1.0 (meet-in-the-middle web app; https://midway-gold.vercel.app)'

const FILTERS: Record<string, string[]> = {
  restaurant: ['["amenity"="restaurant"]'],
  cafe: ['["amenity"="cafe"]'],
  fun: [
    '["amenity"~"^(cinema|theatre|arts_centre)$"]',
    '["leisure"~"^(bowling_alley|escape_game|amusement_arcade|miniature_golf)$"]',
    '["tourism"~"^(museum|gallery)$"]',
  ],
}

type Pt = { lat: number; lng: number }
type Area = { kind: 'circle'; center: Pt; radiusM: number } | { kind: 'polygon'; ring: Pt[] }

const isPt = (p: unknown): p is Pt =>
  !!p &&
  typeof (p as Pt).lat === 'number' &&
  typeof (p as Pt).lng === 'number' &&
  Math.abs((p as Pt).lat) <= 90 &&
  Math.abs((p as Pt).lng) <= 180

function parseArea(a: unknown): Area | null {
  const area = a as Area
  if (area?.kind === 'circle' && isPt(area.center) && typeof area.radiusM === 'number' && area.radiusM > 0 && area.radiusM <= 10_000) {
    return { kind: 'circle', center: area.center, radiusM: area.radiusM }
  }
  if (area?.kind === 'polygon' && Array.isArray(area.ring) && area.ring.length >= 3 && area.ring.length <= 25 && area.ring.every(isPt)) {
    // Keep searches city-sized: reject shapes much wider than ~25 km.
    const lats = area.ring.map((p) => p.lat)
    const lngs = area.ring.map((p) => p.lng)
    if (Math.max(...lats) - Math.min(...lats) > 0.4 || Math.max(...lngs) - Math.min(...lngs) > 0.6) return null
    return { kind: 'polygon', ring: area.ring }
  }
  return null
}

function buildQuery(area: Area, categories: string[]): string {
  const where =
    area.kind === 'circle'
      ? `(around:${Math.round(area.radiusM)},${area.center.lat.toFixed(6)},${area.center.lng.toFixed(6)})`
      : `(poly:"${area.ring.map((p) => `${p.lat.toFixed(6)} ${p.lng.toFixed(6)}`).join(' ')}")`
  const lines = categories.flatMap((c) => FILTERS[c].map((f) => `nwr${f}["name"]${where};`))
  return `[out:json][timeout:25];(${lines.join('')});out center tags 400;`
}

async function ask(endpoint: string, query: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(endpoint, {
    method: 'POST',
    body: new URLSearchParams({ data: query }),
    headers: { 'User-Agent': UA, Accept: '*/*' },
    signal,
  })
  const text = await res.text()
  // Overloaded servers answer with an HTML or XML error page instead of JSON.
  if (!res.ok || !text.trimStart().startsWith('{')) throw new Error(`${endpoint}: ${res.status}`)
  const parsed = JSON.parse(text) as { remark?: string }
  if (parsed.remark?.includes('runtime error')) throw new Error(`${endpoint}: ${parsed.remark}`)
  return text
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  let rawArea: unknown
  try {
    rawArea = JSON.parse(url.searchParams.get('area') ?? 'null')
  } catch {
    return json({ error: 'That search area is not valid.' }, 400)
  }
  const area = parseArea(rawArea)
  const categories = [...new Set((url.searchParams.get('categories') ?? '').split(',').filter((c) => c in FILTERS))]
  if (!area) return json({ error: 'That search area is not valid or is too large.' }, 400)
  if (categories.length === 0) return json({ elements: [] })

  const query = buildQuery(area, categories)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 28_000)
  try {
    const text = await Promise.any(ENDPOINTS.map((ep) => ask(ep, query, ctrl.signal)))
    return new Response(text, {
      headers: {
        'content-type': 'application/json',
        // Friends in the same meetup make the same search: cache it for an hour.
        'cache-control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    })
  } catch {
    return json({ error: 'The places service is busy right now. Try again in a minute.' }, 503)
  } finally {
    clearTimeout(timer)
    ctrl.abort() // stop the slower servers
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}
