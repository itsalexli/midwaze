import { describe, expect, it } from 'vitest'
import { isOpenAt } from './hours'
import { rankPlaces } from './rank'
import type { Place } from './places'

// 2027-01-04 is a Monday.
const at = (day: number, hh: number, mm = 0) => new Date(2027, 0, 4 + day, hh, mm)

describe('isOpenAt', () => {
  it('reads weekday ranges and days off', () => {
    const h = 'Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off'
    expect(isOpenAt(h, at(0, 10))).toBe(true)
    expect(isOpenAt(h, at(0, 18))).toBe(false)
    expect(isOpenAt(h, at(5, 11))).toBe(true)
    expect(isOpenAt(h, at(6, 12))).toBe(false)
  })
  it('handles split shifts and hours past midnight', () => {
    expect(isOpenAt('Tu-Su 11:30-14:30,17:00-22:00', at(1, 15))).toBe(false)
    expect(isOpenAt('Tu-Su 11:30-14:30,17:00-22:00', at(1, 18))).toBe(true)
    // Friday night bar, still open at 1 am Saturday.
    expect(isOpenAt('Mo-Sa 18:00-02:00', at(5, 1))).toBe(true)
    expect(isOpenAt('Mo-Sa 18:00-02:00', at(5, 3))).toBe(false)
  })
  it('knows 24/7 and gives up on what it cannot read', () => {
    expect(isOpenAt('24/7', at(3, 4))).toBe(true)
    expect(isOpenAt('sunrise-sunset', at(3, 12))).toBeNull()
    expect(isOpenAt('Mo-Fr 09:00-17:00', at(6, 12))).toBeNull() // Sunday not described
    expect(isOpenAt(undefined, at(0, 12))).toBeNull()
  })
})

const place = (id: string, lat: number, lng: number, quality = 0): Place => ({
  id,
  name: id,
  category: 'restaurant',
  kind: 'Restaurant',
  location: { lat, lng },
  distanceM: 0,
  osmUrl: '',
  quality,
})

describe('rankPlaces', () => {
  const people = [
    { lat: 43.65, lng: -79.42 },
    { lat: 43.65, lng: -79.38 },
  ]
  it('puts the fairest place first, not just the closest to the midway', () => {
    // "lopsided" is right beside one friend; "fair" is between them.
    const lopsided = { ...place('lopsided', 43.65, -79.419), distanceM: 100 }
    const fair = { ...place('fair', 43.653, -79.4), distanceM: 300 }
    expect(rankPlaces([lopsided, fair], people, 'best')[0].id).toBe('fair')
    expect(rankPlaces([lopsided, fair], people, 'closest')[0].id).toBe('lopsided')
  })
  it('lets a well-documented place edge out a bare one that is slightly fairer', () => {
    const bare = place('bare', 43.65, -79.4)
    const known = place('known', 43.65, -79.4025, 1)
    expect(rankPlaces([bare, known], people, 'best')[0].id).toBe('known')
  })
})

describe('place filters', () => {
  it('match between the browser and the server function', async () => {
    const client = await import('./places')
    // Built as a path so the browser build's type-check doesn't pull in Node types.
    const server = await import(/* @vite-ignore */ ['..', '..', 'api', 'places'].join('/'))
    expect(server.FILTERS).toEqual(client.FILTERS)
  })
})
