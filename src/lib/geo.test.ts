import { describe, expect, it } from 'vitest'
import {
  convexHull,
  destination,
  distanceMeters,
  geometricMedian,
  planMeeting,
  pointInPolygon,
  polygonAreaKm2,
  formatDistance,
} from './geo'

const toronto = { lat: 43.6532, lng: -79.3832 }

describe('distanceMeters', () => {
  it('measures Toronto to Montreal at about 504 km', () => {
    const montreal = { lat: 45.5019, lng: -73.5674 }
    expect(distanceMeters(toronto, montreal) / 1000).toBeCloseTo(504, -1)
  })
  it('is zero for the same point', () => {
    expect(distanceMeters(toronto, toronto)).toBe(0)
  })
})

describe('geometricMedian', () => {
  it('puts two people exactly halfway', () => {
    const a = { lat: 43.65, lng: -79.4 }
    const b = { lat: 43.65, lng: -79.3 }
    const m = geometricMedian([a, b])
    expect(distanceMeters(m, a)).toBeCloseTo(distanceMeters(m, b), 0)
  })

  it('is not dragged by a cluster the way an average would be', () => {
    // Three friends in one spot, one far away: the median stays with the group.
    const near = { lat: 43.65, lng: -79.38 }
    const far = { lat: 43.85, lng: -79.38 }
    const m = geometricMedian([near, near, near, far])
    expect(distanceMeters(m, near)).toBeLessThan(50)
  })

  it('finds the centre of a symmetric square', () => {
    const c = { lat: 43.7, lng: -79.4 }
    const pts = [0, 90, 180, 270].map((b) => destination(c, 2000, b))
    expect(distanceMeters(geometricMedian(pts), c)).toBeLessThan(5)
  })
})

describe('geometricMedian across continents', () => {
  it('puts the middle of Toronto and Beijing over the Arctic, not the Atlantic', () => {
    const beijing = { lat: 39.9, lng: 116.4 }
    const m = geometricMedian([toronto, beijing])
    expect(m.lat).toBeGreaterThan(70)
    expect(distanceMeters(m, toronto)).toBeCloseTo(distanceMeters(m, beijing), -3)
  })

  it('finds the true minimum for London, New York and Tokyo', () => {
    const ps = [
      { lat: 51.5074, lng: -0.1278 },
      { lat: 40.7128, lng: -74.006 },
      { lat: 35.6762, lng: 139.6503 },
    ]
    const total = (c: { lat: number; lng: number }) => ps.reduce((s, p) => s + distanceMeters(c, p), 0)
    const m = geometricMedian(ps)
    // Not stuck on London: the best spot is out near Iceland.
    expect(distanceMeters(m, ps[0])).toBeGreaterThan(1_000_000)
    // No nearby point does better.
    for (const r of [1_000, 10_000, 100_000]) {
      for (let b = 0; b < 360; b += 30) expect(total(destination(m, r, b))).toBeGreaterThanOrEqual(total(m) - 1)
    }
  })
})

describe('convexHull', () => {
  it('drops points inside the shape', () => {
    const c = { lat: 43.7, lng: -79.4 }
    const corners = [45, 135, 225, 315].map((b) => destination(c, 3000, b))
    const hull = convexHull([...corners, c])
    expect(hull).toHaveLength(4)
    expect(hull).not.toContainEqual(c)
  })
})

describe('pointInPolygon / polygonAreaKm2', () => {
  const c = { lat: 43.7, lng: -79.4 }
  const square = [45, 135, 225, 315].map((b) => destination(c, Math.SQRT2 * 1000, b))
  it('detects inside and outside', () => {
    expect(pointInPolygon(c, convexHull(square))).toBe(true)
    expect(pointInPolygon(destination(c, 5000, 0), convexHull(square))).toBe(false)
  })
  it('measures a 2 km x 2 km square as about 4 km²', () => {
    expect(polygonAreaKm2(convexHull(square))).toBeCloseTo(4, 1)
  })
})

describe('planMeeting', () => {
  it('returns null with nobody', () => {
    expect(planMeeting([])).toBeNull()
  })
  it('uses a circle for two people', () => {
    const plan = planMeeting([toronto, destination(toronto, 5000, 90)])!
    expect(plan.area.kind).toBe('circle')
  })
  it('uses the connecting shape for three spread-out people', () => {
    const pts = [0, 120, 240].map((b) => destination(toronto, 3000, b))
    const plan = planMeeting(pts)!
    expect(plan.area.kind).toBe('polygon')
    expect(plan.distances).toHaveLength(3)
  })
  it('falls back to a circle when everyone is in a line', () => {
    const pts = [0, 2000, 4000].map((d) => destination(toronto, d, 90))
    const plan = planMeeting(pts)!
    expect(plan.area).toMatchObject({ kind: 'circle', reason: 'in-a-line' })
  })
  it('falls back to a circle when the shape is huge', () => {
    const pts = [0, 120, 240].map((b) => destination(toronto, 40_000, b))
    expect(planMeeting(pts)!.area).toMatchObject({ kind: 'circle', reason: 'too-large' })
  })
  it('honours an explicit nearby radius', () => {
    const pts = [0, 120, 240].map((b) => destination(toronto, 3000, b))
    expect(planMeeting(pts, 1500)!.area).toMatchObject({ kind: 'circle', radiusM: 1500 })
  })
})

describe('formatDistance', () => {
  it('formats metres and kilometres', () => {
    expect(formatDistance(432)).toBe('430 m')
    expect(formatDistance(2345)).toBe('2.3 km')
    expect(formatDistance(23_456)).toBe('23 km')
  })
})
