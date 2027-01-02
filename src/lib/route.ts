import type { LatLng } from './geo'

export type TravelMode = 'drive' | 'bike' | 'walk'

export const TRAVEL_MODES: { id: TravelMode; label: string }[] = [
  { id: 'drive', label: 'Drive' },
  { id: 'bike', label: 'Bike' },
  { id: 'walk', label: 'Walk' },
]

export interface Trip {
  distanceM: number
  durationS: number
}

// Free routing servers on OpenStreetMap data, tried in order. Each answers
// everyone's trip to the place in one request.
interface Server {
  url: (from: LatLng[], to: LatLng) => string
  read: (data: unknown, n: number) => (Trip | null)[]
}

const coord = (p: LatLng) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`

/** OSRM, run by FOSSGIS (all modes) and by the OSRM project (cars only). */
function osrm(base: string): Server {
  return {
    url: (from, to) =>
      `${base}${[...from, to].map(coord).join(';')}?sources=${from.map((_, i) => i).join(';')}&destinations=${from.length}&annotations=duration,distance`,
    read: (data, n) => {
      const d = data as { code?: string; durations?: (number | null)[][]; distances?: (number | null)[][] }
      if (d.code !== 'Ok' || !d.durations || !d.distances) throw new Error('Routing failed')
      return Array.from({ length: n }, (_, i) => {
        const durationS = d.durations![i]?.[0]
        const distanceM = d.distances![i]?.[0]
        return durationS == null || distanceM == null ? null : { durationS, distanceM }
      })
    },
  }
}

/** Valhalla, run by FOSSGIS. Quick, and much less strict about how often it's asked. */
function valhalla(costing: string): Server {
  return {
    url: (from, to) => {
      const at = (p: LatLng) => ({ lat: +p.lat.toFixed(5), lon: +p.lng.toFixed(5) })
      const body = { sources: from.map(at), targets: [at(to)], costing, units: 'kilometers' }
      return `https://valhalla1.openstreetmap.de/sources_to_targets?json=${encodeURIComponent(JSON.stringify(body))}`
    },
    read: (data, n) => {
      const rows = (data as { sources_to_targets?: { time: number | null; distance: number | null }[][] }).sources_to_targets
      if (!rows) throw new Error('Routing failed')
      return Array.from({ length: n }, (_, i) => {
        const cell = rows[i]?.[0]
        return cell?.time == null || cell.distance == null ? null : { durationS: cell.time, distanceM: cell.distance * 1000 }
      })
    },
  }
}

const SERVERS: Record<TravelMode, Server[]> = {
  drive: [
    osrm('https://routing.openstreetmap.de/routed-car/table/v1/driving/'),
    osrm('https://router.project-osrm.org/table/v1/driving/'),
    valhalla('auto'),
  ],
  // FOSSGIS's OSRM bike and foot servers only allow a request every few
  // seconds, so they're the backup.
  bike: [valhalla('bicycle'), osrm('https://routing.openstreetmap.de/routed-bike/table/v1/driving/')],
  walk: [valhalla('pedestrian'), osrm('https://routing.openstreetmap.de/routed-foot/table/v1/driving/')],
}

const cache = new Map<string, (Trip | null)[]>()
const cacheKey = (from: LatLng[], to: LatLng, mode: TravelMode) => `${mode}|${[...from, to].map(coord).join(';')}`

/** Already fetched, so it can show without waiting. */
export function cachedTrips(from: LatLng[], to: LatLng, mode: TravelMode): (Trip | null)[] | undefined {
  return cache.get(cacheKey(from, to, mode))
}

/** Road distance and time from each person to the place. null where no route was found. */
export async function tripsTo(from: LatLng[], to: LatLng, mode: TravelMode, signal?: AbortSignal): Promise<(Trip | null)[]> {
  if (from.length === 0) return []
  const key = cacheKey(from, to, mode)
  const hit = cache.get(key)
  if (hit) return hit

  let lastError: unknown
  const servers = SERVERS[mode]
  for (const [n, server] of servers.entries()) {
    const last = n === servers.length - 1
    // The free servers are sometimes slow: give up on one sooner when there's another to try.
    const ctrl = new AbortController()
    const stop = () => ctrl.abort()
    signal?.addEventListener('abort', stop)
    const timer = setTimeout(stop, last ? 20000 : 6000)
    try {
      const url = server.url(from, to)
      let res = await fetch(url, { signal: ctrl.signal })
      // Too many requests and nowhere else to ask: pause briefly and try once more.
      if (res.status === 429 && last) {
        await new Promise((ok) => setTimeout(ok, 1500))
        res = await fetch(url, { signal: ctrl.signal })
      }
      if (!res.ok) throw new Error(`Routing failed (${res.status})`)
      const trips = server.read(await res.json(), from.length)
      cache.set(key, trips)
      return trips
    } catch (err) {
      if (signal?.aborted) throw err
      lastError = err
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Routing failed')
}

/** "4 min", "25 min", "1 h 5 min". */
export function formatDuration(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60))
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

/** A sensible first guess: walking when everyone is close, driving otherwise. */
export function defaultMode(straightLineM: number[]): TravelMode {
  const longest = Math.max(0, ...straightLineM)
  return longest <= 1500 ? 'walk' : 'drive'
}

const GOOGLE_MODE: Record<TravelMode, string> = { drive: 'driving', bike: 'bicycling', walk: 'walking' }

/** Directions in Google Maps, which also has transit. */
export function directionsUrl(from: LatLng, to: LatLng, mode: TravelMode): string {
  const p = (x: LatLng) => `${x.lat.toFixed(6)},${x.lng.toFixed(6)}`
  return `https://www.google.com/maps/dir/?api=1&origin=${p(from)}&destination=${p(to)}&travelmode=${GOOGLE_MODE[mode]}`
}
