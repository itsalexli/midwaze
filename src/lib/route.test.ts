import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultMode, directionsUrl, formatDuration, tripsTo } from './route'

const a = { lat: 43.6629, lng: -79.3957 }
const b = { lat: 43.6532, lng: -79.3832 }
const place = { lat: 43.65, lng: -79.4 }

const ok = (durations: (number | null)[][], distances: (number | null)[][]) =>
  new Response(JSON.stringify({ code: 'Ok', durations, distances }), { status: 200 })

afterEach(() => vi.restoreAllMocks())

describe('formatDuration', () => {
  it('rounds to minutes and switches to hours past 60', () => {
    expect(formatDuration(20)).toBe('1 min')
    expect(formatDuration(12 * 60 + 20)).toBe('12 min')
    expect(formatDuration(60 * 60)).toBe('1 h')
    expect(formatDuration(65 * 60)).toBe('1 h 5 min')
  })
})

describe('defaultMode', () => {
  it('walks when everyone is close, drives otherwise', () => {
    expect(defaultMode([800, 1400])).toBe('walk')
    expect(defaultMode([800, 6000])).toBe('drive')
  })
})

describe('directionsUrl', () => {
  it('opens Google Maps directions in the same mode', () => {
    const url = directionsUrl(a, place, 'bike')
    expect(url).toContain('origin=43.662900,-79.395700')
    expect(url).toContain('destination=43.650000,-79.400000')
    expect(url).toContain('travelmode=bicycling')
  })
})

describe('tripsTo', () => {
  it('asks for everyone in one request and reads each trip', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(ok([[400], [230]], [[2550], [1790]]))
    const trips = await tripsTo([a, b], place, 'walk')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const url = String(fetchMock.mock.calls[0][0])
    expect(url).toContain('routed-foot')
    expect(url).toContain('sources=0;1&destinations=2')
    expect(trips).toEqual([
      { durationS: 400, distanceM: 2550 },
      { durationS: 230, distanceM: 1790 },
    ])
  })

  it('marks people with no route', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(ok([[null], [300]], [[null], [2000]]))
    const trips = await tripsTo([{ lat: 1, lng: 1 }, b], place, 'bike')
    expect(trips[0]).toBeNull()
    expect(trips[1]).toEqual({ durationS: 300, distanceM: 2000 })
  })

  it('falls back to the second server for driving', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(ok([[100]], [[900]]))
    const trips = await tripsTo([{ lat: 2, lng: 2 }], place, 'drive')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1][0])).toContain('router.project-osrm.org')
    expect(trips).toEqual([{ durationS: 100, distanceM: 900 }])
  })

  it('throws when every server fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('busy', { status: 503 }))
    await expect(tripsTo([{ lat: 3, lng: 3 }], place, 'walk')).rejects.toThrow()
  })
})

describe('tripsTo when rate limited', () => {
  it('waits and tries once more', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(ok([[60]], [[500]]))
    const pending = tripsTo([{ lat: 4, lng: 4 }], place, 'bike')
    await vi.advanceTimersByTimeAsync(1600)
    await expect(pending).resolves.toEqual([{ durationS: 60, distanceM: 500 }])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})
