import { useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORIES, type CategoryId, type Place, describe } from '../lib/places'
import { distanceMeters, formatDistance, type LatLng, type SearchArea } from '../lib/geo'
import { CATEGORY_COLORS, placeColor } from '../lib/colors'
import { isOpenAt } from '../lib/hours'
import { rankPlaces, type SortMode } from '../lib/rank'
import { defaultMode, type TravelMode } from '../lib/route'
import { Trips, type Traveler } from './Trips'
import { AddressInput } from './AddressInput'
import type { AddressSuggestion } from '../lib/geocode'

interface Props {
  area: SearchArea
  categories: CategoryId[]
  onToggleCategory: (id: CategoryId) => void
  nearbyRadius: number | null
  onNearbyRadius: (r: number | null) => void
  places: Place[]
  /** Everyone's address, to rank places and show each person's trip. */
  people: Traveler[]
  loading: boolean
  /** The search has been running for a while. */
  slow?: boolean
  error: string | null
  onRetry: () => void
  selectedPlaceId: string | null
  onSelectPlace: (id: string) => void
  /** Where searches for a custom place are biased to. */
  midpoint: LatLng
  /** A place someone looked up by name or address, pinned at the top. */
  custom: Place | null
  onCustom: (s: AddressSuggestion | null) => void
  /** The shortlist, most votes first. */
  picks: { place: Place; voters: Voter[] }[]
  /** off: the database can't store votes yet. join: this person hasn't added their address. */
  voting: 'off' | 'join' | 'on'
  myId: string | null
  onVote: (p: Place) => Promise<void>
}

export interface Voter {
  id: string
  name: string
  color: string
}

function Heart({ filled }: { filled: boolean }) {
  return (
    <svg className="heart" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 20.5s-7.5-4.6-9.2-9.6C1.6 7.3 4 4 7.4 4c2 0 3.6 1.1 4.6 2.7C13 5.1 14.6 4 16.6 4 20 4 22.4 7.3 21.2 10.9c-1.7 5-9.2 9.6-9.2 9.6Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.8"
      />
    </svg>
  )
}

const RADII = [500, 1000, 2000, 5000]
const SHOW = 80

/** Why the search covers what it does, shown on hover over the search picker. */
function areaNote(a: SearchArea): string | null {
  if (a.kind === 'polygon') return `Inside the shape connecting everyone (${a.areaKm2 < 1 ? a.areaKm2.toFixed(2) : a.areaKm2.toFixed(1)} km²)`
  switch (a.reason) {
    case 'two-people':
      return `Within ${formatDistance(a.radiusM)} of the middle. Two addresses make a line, not a shape, so we search a circle.`
    case 'in-a-line':
      return `Within ${formatDistance(a.radiusM)} of the middle. Everyone is roughly in a line, so we search a circle.`
    case 'widened':
      return `Nothing much right at the middle, so we widened the search to ${formatDistance(a.radiusM)} around it.`
    case 'too-large':
      return `Within ${formatDistance(a.radiusM)} of the middle. The full shape is too big to search all at once.`
    default:
      return null
  }
}

export function PlacesPanel(props: Props) {
  const { area, categories, places, loading, error } = props
  const [sort, setSort] = useState<SortMode>('best')
  const ranked = useMemo(() => rankPlaces(places, props.people, sort), [places, props.people, sort])
  // null until someone picks a way to travel, so each place gets a sensible guess.
  const [mode, setMode] = useState<TravelMode | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [searchKey, setSearchKey] = useState(0)
  const [voteError, setVoteError] = useState<string | null>(null)
  const [voting, setVoting] = useState(false)
  const pickVoters = useMemo(() => new Map(props.picks.map((pk) => [pk.place.id, pk.voters])), [props.picks])
  const listed = useMemo(() => ranked.filter((p) => !pickVoters.has(p.id)), [ranked, pickVoters])

  const vote = async (p: Place) => {
    setVoting(true)
    setVoteError(null)
    try {
      await props.onVote(p)
      // The place moves in or out of the picks: keep it in view.
      requestAnimationFrame(() => listRef.current?.querySelector('li.open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
    } catch (e) {
      setVoteError(e instanceof Error ? e.message : 'Could not save your vote.')
    } finally {
      setVoting(false)
    }
  }

  const row = (p: Place) => {
    const open = isOpenAt(p.openingHours, now)
    const selected = p.id === props.selectedPlaceId
    const voters = pickVoters.get(p.id) ?? []
    const mine = !!props.myId && voters.some((v) => v.id === props.myId)
    return (
      <li key={p.id} className={selected ? 'open' : ''}>
        <button
          type="button"
          className={`place ${selected ? 'selected' : ''}`}
          aria-expanded={selected}
          onClick={() => props.onSelectPlace(p.id)}
        >
          <span className={`place-dot ${p.category === 'custom' ? 'hollow' : ''}`} style={{ background: placeColor(p) }} aria-hidden="true" />
          <span className="place-body">
            <span className="place-name">{p.name}</span>
            <span className="place-meta">
              {open && <span className="open-now">Open now</span>}
              {describe(p)}
              {p.address ? `, ${p.address}` : ''}
            </span>
          </span>
          {voters.length > 0 && (
            <span className="place-votes" aria-label={`${voters.length} ${voters.length === 1 ? 'vote' : 'votes'}`}>
              <Heart filled={mine} />
              {voters.length}
            </span>
          )}
          <span className="place-dist">{formatDistance(p.distanceM)}</span>
        </button>
        {selected && (
          <Trips
            to={p.location}
            people={props.people}
            mode={mode ?? defaultMode(props.people.map((x) => distanceMeters(x, p.location)))}
            onMode={setMode}
          >
            {props.voting !== 'off' && (
              <div className="vote-row">
                {props.voting === 'join' ? (
                  <span className="vote-hint">Add your address in People to vote</span>
                ) : (
                  <button type="button" className={`vote-btn ${mine ? 'on' : ''}`} aria-pressed={mine} disabled={voting} onClick={() => vote(p)}>
                    <Heart filled={mine} />
                    {mine ? 'Voted' : 'Vote'}
                  </button>
                )}
                {voters.length > 0 && (
                  <span className="voters" aria-label={`Voted: ${voters.map((v) => v.name).join(', ')}`}>
                    {voters.map((v) => (
                      <span key={v.id} className="trip-avatar" style={{ background: v.color }} title={v.name} aria-hidden="true">
                        {(v.name[0] ?? '?').toUpperCase()}
                      </span>
                    ))}
                  </span>
                )}
                {voteError && <span className="vote-hint error">{voteError}</span>}
              </div>
            )}
          </Trips>
        )}
      </li>
    )
  }
  const customShown = props.custom && !pickVoters.has(props.custom.id) ? props.custom : null
  // A place picked on the map: bring it into view in the list (not on phones,
  // where the list is below the map and jumping the page would be confusing).
  useEffect(() => {
    if (!props.selectedPlaceId || window.matchMedia('(max-width: 820px)').matches) return
    listRef.current?.querySelector('li.open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [props.selectedPlaceId])
  // "Open now" labels refresh every minute.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(t)
  }, [])

  return (
    <section className="panel-section">
      <div className="section-head">
        <h2>Places in the middle</h2>
        {!loading && !error && <span className="count">{places.length}</span>}
      </div>

      <div ref={listRef}>
      <div className="place-search">
        <AddressInput
          key={searchKey}
          value={null}
          near={props.midpoint}
          label="Find a place by name or address"
          placeholder="Find a place by name or address"
          onChange={(s) => {
            if (!s) return
            props.onCustom(s)
            setSearchKey((k) => k + 1)
          }}
        />
      </div>
      {customShown && (
        <ul className="place-list pinned">
          {row(customShown)}
          <li className="pinned-actions">
            <button type="button" className="link-btn" onClick={() => props.onCustom(null)}>
              Remove
            </button>
          </li>
        </ul>
      )}
      {props.picks.length > 0 && (
        <>
          <h3 className="list-label">Picks</h3>
          <ul className="place-list picks">{props.picks.map((pk) => row(pk.place))}</ul>
        </>
      )}

      <div className="chips" role="group" aria-label="Kinds of places">
        {CATEGORIES.map((c) => {
          const on = categories.includes(c.id)
          return (
            <button
              key={c.id}
              type="button"
              className={`chip ${on ? 'on' : ''}`}
              style={
                {
                  '--chip': CATEGORY_COLORS[c.id],
                  '--chip-on': c.id === 'cafe' ? '#fff' : CATEGORY_COLORS[c.id],
                } as React.CSSProperties
              }
              aria-pressed={on}
              onClick={() => props.onToggleCategory(c.id)}
            >
              <span className="chip-swatch" aria-hidden="true" />
              {c.label}
            </button>
          )
        })}
      </div>

      <div className="area-row">
        <label className="muted small" htmlFor="area-select">
          Search
        </label>
        <select
          id="area-select"
          title={areaNote(area) ?? undefined}
          value={props.nearbyRadius ?? 'auto'}
          onChange={(e) => props.onNearbyRadius(e.target.value === 'auto' ? null : Number(e.target.value))}
        >
          <option value="auto">The whole middle area</option>
          {RADII.map((r) => (
            <option key={r} value={r}>
              Within {formatDistance(r)} of the middle
            </option>
          ))}
        </select>
      </div>
      <div className="area-row sort-row">
        <label className="muted small" htmlFor="sort-select">
          Sort
        </label>
        <select
          id="sort-select"
          title={sort === 'best' ? 'Places where nobody has a long trip come first' : 'Places nearest the midway come first'}
          value={sort} onChange={(e) => setSort(e.target.value as SortMode)}>
          <option value="best">Fairest for everyone</option>
          <option value="closest">Closest to the midway</option>
        </select>
      </div>

      {categories.length === 0 ? (
        <p className="empty">Pick a kind of place above.</p>
      ) : loading ? (
        <>
        {props.slow && (
          <p className="slow-note" role="status">
            Still looking, the free map servers are slow right now.
          </p>
        )}
        <ul className="place-list" aria-busy="true">
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="place skeleton" />
          ))}
        </ul>
        </>
      ) : error ? (
        <div className="empty">
          <p>{error}</p>
          <button type="button" className="btn-ghost" onClick={props.onRetry}>
            Try again
          </button>
        </div>
      ) : places.length === 0 ? (
        <p className="empty">Nothing found here. Try more kinds of places, or search a wider circle.</p>
      ) : (
        <>
        {props.picks.length > 0 && <h3 className="list-label">All places</h3>}
        <ul className="place-list reveal">
          {listed.slice(0, SHOW).map((p) => row(p))}
          {places.length > SHOW && (
            <li className="muted small more">
              Showing the top {SHOW} of {places.length}.
            </li>
          )}
        </ul>
        </>
      )}
      </div>
      <p className="credit">Place data © OpenStreetMap contributors</p>
    </section>
  )
}
