import https from 'node:https'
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
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]
const UA = 'Midwaze/1.0 (meet-in-the-middle web app; https://midwaze.com)'

/** Same as FILTERS in src/lib/places.ts (a test checks). */
export const FILTERS: Record<string, string[]> = {
  restaurant: ['nwr["amenity"~"^(restaurant|fast_food|food_court|pub|biergarten)$"]'],
  cafe: ['nwr["amenity"~"^(cafe|ice_cream)$"]', 'nwr["shop"~"^(bakery|pastry)$"]'],
  fun: [
    'nwr["amenity"~"^(cinema|theatre|arts_centre|bar|nightclub|music_venue|karaoke_box|events_venue)$"]',
    'nwr["leisure"~"^(bowling_alley|escape_game|amusement_arcade|miniature_golf|trampoline_park|water_park|ice_rink)$"]',
    'nwr["leisure"="sports_centre"]["sport"~"climbing|bowling|billiards|table_tennis|golf"]',
    'nwr["tourism"~"^(museum|gallery|attraction|aquarium|zoo|theme_park)$"]',
    // Parks only as shapes, so their size can be checked (see parsePlaces).
    'wr["leisure"~"^(park|garden)$"]',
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

const where = (area: Area) =>
  area.kind === 'circle'
    ? `(around:${Math.round(area.radiusM)},${area.center.lat.toFixed(5)},${area.center.lng.toFixed(5)})`
    : `(poly:"${area.ring.map((p) => `${p.lat.toFixed(5)} ${p.lng.toFixed(5)}`).join(' ')}")`

/** Same query as buildQuery in src/lib/places.ts. */
function buildQuery(area: Area, categories: string[], wide?: Area): string {
  const set = (a: Area) => [...categories].sort().flatMap((c) => FILTERS[c].map((f) => `${f}["name"]${where(a)};`)).join('')
  if (!wide) return `[out:json][timeout:25];(${set(area)});out tags bb 2000;`
  return `[out:json][timeout:25];(${set(area)})->.a;.a out tags bb 2000;(${set(wide)})->.b;(.b; - .a;);out tags bb 1000;`
}

/**
 * POST a query with Node's https module rather than fetch(): overpass-api.de
 * answers 406 to Node's fetch (it dislikes its default headers) but accepts a
 * plain request like this one.
 */
function post(endpoint: string, body: string, signal: AbortSignal): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      endpoint,
      {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          Accept: '*/*',
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
        },
        signal,
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (text += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }))
        res.on('error', reject)
      },
    )
    req.on('error', reject)
    req.end(body)
  })
}

async function ask(endpoint: string, query: string, signal: AbortSignal): Promise<string> {
  const host = new URL(endpoint).host
  const started = Date.now()
  const { status, text } = await post(endpoint, new URLSearchParams({ data: query }).toString(), signal).catch((e: Error) => {
    throw new Error(`${host}: ${e.name} after ${Date.now() - started} ms`)
  })
  // Overloaded servers answer with an HTML or XML error page instead of JSON.
  if (status !== 200 || !text.trimStart().startsWith('{')) throw new Error(`${host}: HTTP ${status}`)
  const parsed = JSON.parse(text) as { remark?: string }
  if (parsed.remark?.includes('runtime error')) throw new Error(`${host}: ${parsed.remark.slice(0, 80)}`)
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

  const widenM = Number(url.searchParams.get('widen'))
  const center = area.kind === 'circle' ? area.center : area.ring[0]
  const wide: Area | undefined =
    widenM > 0 && widenM <= 10_000
      ? { kind: 'circle', center: area.kind === 'circle' ? area.center : center, radiusM: widenM }
      : undefined
  const query = buildQuery(area, categories, wide)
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
  } catch (err) {
    // Say which servers failed and how, to make outages easy to diagnose.
    const reasons = err instanceof AggregateError ? err.errors.map((e) => String(e?.message ?? e)) : [String(err)]
    return json({ error: 'The places service is busy right now. Try again in a minute.', tried: reasons }, 503)
  } finally {
    clearTimeout(timer)
    ctrl.abort() // stop the slower servers
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}
