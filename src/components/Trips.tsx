import { useEffect, useState, type ReactNode } from 'react'
import { formatDistance, type LatLng } from '../lib/geo'
import { TRAVEL_MODES, cachedTrips, directionsUrl, formatDuration, tripsTo, type Trip, type TravelMode } from '../lib/route'

export interface Traveler extends LatLng {
  name: string
  color: string
}

interface Props {
  to: LatLng
  people: Traveler[]
  mode: TravelMode
  onMode: (m: TravelMode) => void
  /** Shown under the trips, e.g. the vote button. */
  children?: ReactNode
}

type State = { key: string; trips: (Trip | null)[] | null; failed: boolean }

/** Each person's trip to the picked place: road distance and time. */
export function Trips({ to, people, mode, onMode, children }: Props) {
  const [retry, setRetry] = useState(0)
  // Includes retry, so trying again shows the loading bars instead of the old error.
  const key = `${mode}|${to.lat},${to.lng}|${people.map((p) => `${p.lat},${p.lng}`).join(';')}|${retry}`
  const [state, setState] = useState<State>({ key: '', trips: null, failed: false })

  useEffect(() => {
    const ctrl = new AbortController()
    // A short wait, so tapping quickly through places or modes only asks for the last one.
    const t = setTimeout(() => {
      tripsTo(people, to, mode, ctrl.signal).then(
        (trips) => setState({ key, trips, failed: false }),
        () => !ctrl.signal.aborted && setState({ key, trips: null, failed: true }),
      )
    }, 300)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
    // key covers people, to, mode and retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const current = state.key === key ? state : null
  const trips = current?.trips ?? cachedTrips(people, to, mode) ?? null
  const longest = trips ? Math.max(...trips.map((t) => t?.durationS ?? 0)) : 0

  return (
    <div className="trips">
      <div className="trip-modes" role="group" aria-label="How people travel">
        {TRAVEL_MODES.map((m) => (
          <button key={m.id} type="button" className={m.id === mode ? 'on' : ''} aria-pressed={m.id === mode} onClick={() => onMode(m.id)}>
            {m.label}
          </button>
        ))}
        {mode === 'drive' && <span className="trip-note">No traffic</span>}
      </div>

      {current?.failed ? (
        <p className="trip-error">
          Couldn't get travel times.{' '}
          <button type="button" className="link-btn" onClick={() => setRetry((r) => r + 1)}>
            Try again
          </button>
        </p>
      ) : (
        <ul className="trip-list" aria-busy={!trips}>
          {people.map((p, i) => {
            const t = trips?.[i]
            return (
              <li key={i}>
                <a href={directionsUrl(p, to, mode)} target="_blank" rel="noreferrer" title={`Directions for ${p.name} in Google Maps`}>
                  <span className="trip-avatar" style={{ background: p.color }} aria-hidden="true">
                    {(p.name[0] ?? '?').toUpperCase()}
                  </span>
                  <span className="trip-name">{p.name}</span>
                  {!trips ? (
                    <span className="trip-loading" aria-hidden="true" />
                  ) : t ? (
                    <>
                      <span className="trip-km">{formatDistance(t.distanceM)}</span>
                      <span className={`trip-time ${trips.length > 1 && t.durationS === longest ? 'longest' : ''}`}>
                        {formatDuration(t.durationS)}
                      </span>
                    </>
                  ) : (
                    <span className="trip-km">No route</span>
                  )}
                </a>
              </li>
            )
          })}
        </ul>
      )}
      {children}
    </div>
  )
}
