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

const valhallaOk = (cells: ({ time: number; distance: number } | null)[]) =>
  new Response(
    JSON.stringify({ sources_to_targets: cells.map((c, i) => [{ from_index: i, to_index: 0, time: c?.time ?? null, distance: c?.distance ?? null }]) }),
    { status: 200 },
  )

describe('tripsTo', () => {
  it('asks Valhalla for everyone at once when walking', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      valhallaOk([
        { time: 400, distance: 2.55 },
        { time: 230, distance: 1.79 },
      ]),
    )
    const trips = await tripsTo([a, b], place, 'walk')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const url = decodeURIComponent(String(fetchMock.mock.calls[0][0]))
    expect(url).toContain('valhalla1.openstreetmap.de/sources_to_targets')
    expect(url).toContain('"costing":"pedestrian"')
    expect(trips).toEqual([
      { durationS: 400, distanceM: 2550 },
      { durationS: 230, distanceM: 1790 },
    ])
  })

  it('marks people with no route', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(valhallaOk([null, { time: 300, distance: 2 }]))
    const trips = await tripsTo([{ lat: 1, lng: 1 }, b], place, 'bike')
    expect(trips[0]).toBeNull()
    expect(trips[1]).toEqual({ durationS: 300, distanceM: 2000 })
  })

  it('reads OSRM for driving, in one request', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(ok([[400], [230]], [[2550], [1790]]))
    const trips = await tripsTo([a, b], { lat: 43.66, lng: -79.41 }, 'drive')
    const url = String(fetchMock.mock.calls[0][0])
    expect(url).toContain('routed-car')
    expect(url).toContain('sources=0;1&destinations=2')
    expect(trips).toEqual([
      { durationS: 400, distanceM: 2550 },
      { durationS: 230, distanceM: 1790 },
    ])
  })

  it('falls back to the next server', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(ok([[100]], [[900]]))
    const trips = await tripsTo([{ lat: 2, lng: 2 }], place, 'drive')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1][0])).toContain('router.project-osrm.org')
    expect(trips).toEqual([{ durationS: 100, distanceM: 900 }])
  })

  it('uses the OSRM bike server when Valhalla fails', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('too far', { status: 400 }))
      .mockResolvedValueOnce(ok([[700]], [[3000]]))
    const trips = await tripsTo([{ lat: 5, lng: 5 }], place, 'bike')
    expect(String(fetchMock.mock.calls[1][0])).toContain('routed-bike')
    expect(trips).toEqual([{ durationS: 700, distanceM: 3000 }])
  })

  it('throws when every server fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('busy', { status: 503 }))
    await expect(tripsTo([{ lat: 3, lng: 3 }], place, 'walk')).rejects.toThrow()
  })
})

describe('tripsTo when rate limited', () => {
  it('moves on, and pauses before trying the last server again', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(ok([[60]], [[500]]))
    const pending = tripsTo([{ lat: 4, lng: 4 }], place, 'bike')
    await vi.advanceTimersByTimeAsync(1600)
    await expect(pending).resolves.toEqual([{ durationS: 60, distanceM: 500 }])
    expect(fetchMock).toHaveBeenCalledTimes(3)
    vi.useRealTimers()
  })
})
