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

// Free OSRM servers run by FOSSGIS on OpenStreetMap data. One request gets
// everyone's trip to the place at once.
const PROFILE: Record<TravelMode, string> = { drive: 'car', bike: 'bike', walk: 'foot' }
const serversFor = (mode: TravelMode) => [
  `https://routing.openstreetmap.de/routed-${PROFILE[mode]}/table/v1/driving/`,
  // The OSRM demo server only has cars, so it only backs up driving.
  ...(mode === 'drive' ? ['https://router.project-osrm.org/table/v1/driving/'] : []),
]

const cache = new Map<string, (Trip | null)[]>()
const coord = (p: LatLng) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`

/** Already fetched, so it can show without waiting. */
export function cachedTrips(from: LatLng[], to: LatLng, mode: TravelMode): (Trip | null)[] | undefined {
  return cache.get(`${mode}|${[...from, to].map(coord).join(';')}`)
}

/** Road distance and time from each person to the place. null where no route was found. */
export async function tripsTo(from: LatLng[], to: LatLng, mode: TravelMode, signal?: AbortSignal): Promise<(Trip | null)[]> {
  if (from.length === 0) return []
  const coords = [...from, to].map(coord).join(';')
  const key = `${mode}|${coords}`
  const hit = cache.get(key)
  if (hit) return hit

  const sources = from.map((_, i) => i).join(';')
  const query = `${coords}?sources=${sources}&destinations=${from.length}&annotations=duration,distance`
  let lastError: unknown
  const servers = serversFor(mode)
  for (const [n, base] of servers.entries()) {
    // The free servers are sometimes slow: give up on one sooner when there's another to try.
    const ctrl = new AbortController()
    const stop = () => ctrl.abort()
    signal?.addEventListener('abort', stop)
    const timer = setTimeout(stop, n < servers.length - 1 ? 6000 : 20000)
    try {
      let res = await fetch(base + query, { signal: ctrl.signal })
      // Too many requests: the free servers ask for a short pause, so try once more after one.
      if (res.status === 429) {
        await new Promise((ok) => setTimeout(ok, 1500))
        res = await fetch(base + query, { signal: ctrl.signal })
      }
      if (!res.ok) throw new Error(`Routing failed (${res.status})`)
      const data = (await res.json()) as { code: string; durations?: (number | null)[][]; distances?: (number | null)[][] }
      if (data.code !== 'Ok' || !data.durations || !data.distances) throw new Error('Routing failed')
      const trips = from.map((_, i) => {
        const durationS = data.durations![i]?.[0]
        const distanceM = data.distances![i]?.[0]
        return durationS == null || distanceM == null ? null : { durationS, distanceM }
      })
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
