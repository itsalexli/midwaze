export interface LatLng {
  lat: number
  lng: number
}

const EARTH_RADIUS_M = 6_371_000
const toRad = (d: number) => (d * Math.PI) / 180
const toDeg = (r: number) => (r * 180) / Math.PI

/** Great-circle distance in meters. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

interface XY {
  x: number
  y: number
}

/**
 * A flat projection centred on the group. Accurate enough for the distances
 * people travel to meet up (a few hundred km at most).
 */
function makeProjection(points: LatLng[]) {
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length
  const lng0 = points.reduce((s, p) => s + p.lng, 0) / points.length
  const kx = Math.cos(toRad(lat0)) * toRad(1) * EARTH_RADIUS_M
  const ky = toRad(1) * EARTH_RADIUS_M
  return {
    toXY: (p: LatLng): XY => ({ x: (p.lng - lng0) * kx, y: (p.lat - lat0) * ky }),
    toLatLng: (p: XY): LatLng => ({ lat: p.y / ky + lat0, lng: p.x / kx + lng0 }),
  }
}

const toVec = (p: LatLng): [number, number, number] => {
  const la = toRad(p.lat)
  const lo = toRad(p.lng)
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]
}
const fromVec = ([x, y, z]: [number, number, number]): LatLng => ({
  lat: toDeg(Math.atan2(z, Math.hypot(x, y))),
  lng: toDeg(Math.atan2(y, x)),
})

/**
 * The geometric median: the point with the smallest total distance to every
 * person, so nobody is pulled far out of their way. Uses Weiszfeld's algorithm
 * on the globe itself (3D points on a unit sphere), so it stays right even for
 * friends on different continents.
 */
export function geometricMedian(points: LatLng[]): LatLng {
  if (points.length === 0) throw new Error('No points')
  if (points.length === 1) return { ...points[0] }
  const vs = points.map(toVec)
  const norm = (v: number[]) => Math.hypot(v[0], v[1], v[2])
  let cur = [0, 0, 0]
  for (const v of vs) for (let k = 0; k < 3; k++) cur[k] += v[k] / vs.length
  if (norm(cur) < 1e-9) return { ...points[0] } // perfectly opposite sides of the Earth
  cur = cur.map((c) => c / norm(cur))
  for (let i = 0; i < 300; i++) {
    const next = [0, 0, 0]
    let wsum = 0
    for (const v of vs) {
      // Angular (great-circle) distance between the guess and this person.
      const d = Math.acos(Math.min(1, Math.max(-1, v[0] * cur[0] + v[1] * cur[1] + v[2] * cur[2])))
      if (d < 1e-10) return fromVec(v as [number, number, number])
      // On a sphere the weight is 1/sin(d), not 1/d. They match for nearby
      // people but drift apart past a few thousand km.
      const w = 1 / Math.sin(d)
      for (let k = 0; k < 3; k++) next[k] += v[k] * w
      wsum += w
    }
    const n = norm(next)
    if (n < 1e-12 || wsum === 0) break
    const moved = Math.hypot(next[0] / n - cur[0], next[1] / n - cur[1], next[2] / n - cur[2])
    cur = next.map((c) => c / n)
    if (moved * EARTH_RADIUS_M < 0.01) break
  }
  return fromVec(cur as [number, number, number])
}

/** Convex hull (Andrew's monotone chain). Returns the ring counter-clockwise, unclosed. */
export function convexHull(points: LatLng[]): LatLng[] {
  if (points.length < 3) return points.map((p) => ({ ...p }))
  const proj = makeProjection(points)
  const xy = points
    .map((p) => ({ ...proj.toXY(p), src: p }))
    .sort((a, b) => a.x - b.x || a.y - b.y)
  const cross = (o: XY, a: XY, b: XY) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lower: typeof xy = []
  for (const p of xy) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: typeof xy = []
  for (let i = xy.length - 1; i >= 0; i--) {
    const p = xy[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
    upper.push(p)
  }
  return lower
    .slice(0, -1)
    .concat(upper.slice(0, -1))
    .map((p) => ({ ...p.src }))
}

/** Area of a polygon ring in square kilometres. */
export function polygonAreaKm2(ring: LatLng[]): number {
  if (ring.length < 3) return 0
  const proj = makeProjection(ring)
  const xy = ring.map(proj.toXY)
  let sum = 0
  for (let i = 0; i < xy.length; i++) {
    const a = xy[i]
    const b = xy[(i + 1) % xy.length]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2 / 1e6
}

/** Ray-casting point-in-polygon test. */
export function pointInPolygon(p: LatLng, ring: LatLng[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if (a.lat > p.lat !== b.lat > p.lat) {
      const lngAtLat = ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng
      if (p.lng < lngAtLat) inside = !inside
    }
  }
  return inside
}

/** Point a given distance (m) and bearing (deg) from a start point. */
export function destination(start: LatLng, distanceM: number, bearingDeg: number): LatLng {
  const d = distanceM / EARTH_RADIUS_M
  const br = toRad(bearingDeg)
  const lat1 = toRad(start.lat)
  const lng1 = toRad(start.lng)
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br))
  const lng2 =
    lng1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2))
  return { lat: toDeg(lat2), lng: ((toDeg(lng2) + 540) % 360) - 180 }
}

export type SearchArea =
  | { kind: 'polygon'; ring: LatLng[]; areaKm2: number }
  | { kind: 'circle'; center: LatLng; radiusM: number; reason: 'two-people' | 'in-a-line' | 'too-large' | 'nearby' | 'widened' }

export interface MeetingPlan {
  midpoint: LatLng
  hull: LatLng[] // the shape connecting everyone (may be 2 points = a line)
  area: SearchArea
  /** How far each person is from the midpoint, in the same order as the input. */
  distances: number[]
}

/** Shapes bigger than this are too slow to search in full, so we search near the midpoint instead. */
export const MAX_POLYGON_KM2 = 120
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * Work out the meeting point and the area to look for places in.
 * - 3+ people spread out: the shape connecting everyone.
 * - 2 people (or everyone in a straight line): a circle around the middle.
 * - A huge shape: a circle around the midpoint, so the search stays fast.
 */
export function planMeeting(points: LatLng[], nearbyRadiusM?: number): MeetingPlan | null {
  if (points.length === 0) return null
  const midpoint = geometricMedian(points)
  const distances = points.map((p) => distanceMeters(p, midpoint))
  const hull = convexHull(points)
  const spread = Math.max(...distances)

  if (nearbyRadiusM) {
    return { midpoint, hull, distances, area: { kind: 'circle', center: midpoint, radiusM: nearbyRadiusM, reason: 'nearby' } }
  }

  const circleRadius = clamp(spread * 0.35, 600, 4000)
  if (points.length === 1) {
    return { midpoint, hull, distances, area: { kind: 'circle', center: midpoint, radiusM: 1000, reason: 'nearby' } }
  }
  if (points.length === 2) {
    return { midpoint, hull, distances, area: { kind: 'circle', center: midpoint, radiusM: circleRadius, reason: 'two-people' } }
  }
  const areaKm2 = polygonAreaKm2(hull)
  // A sliver-thin shape means everyone is roughly in a line.
  const thinness = areaKm2 / Math.max(1e-9, (spread / 1000) ** 2)
  if (hull.length < 3 || thinness < 0.02) {
    return { midpoint, hull, distances, area: { kind: 'circle', center: midpoint, radiusM: circleRadius, reason: 'in-a-line' } }
  }
  if (areaKm2 > MAX_POLYGON_KM2) {
    return { midpoint, hull, distances, area: { kind: 'circle', center: midpoint, radiusM: 3000, reason: 'too-large' } }
  }
  return { midpoint, hull, distances, area: { kind: 'polygon', ring: hull, areaKm2 } }
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`
  if (m < 10_000) return `${(m / 1000).toFixed(1).replace(/\.0$/, '')} km`
  return `${Math.round(m / 1000)} km`
}
