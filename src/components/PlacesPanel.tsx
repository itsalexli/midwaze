import { useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORIES, type CategoryId, type Place, describe } from '../lib/places'
import { distanceMeters, formatDistance, type SearchArea } from '../lib/geo'
import { CATEGORY_COLORS } from '../lib/colors'
import { isOpenAt } from '../lib/hours'
import { rankPlaces, type SortMode } from '../lib/rank'
import { defaultMode, type TravelMode } from '../lib/route'
import { Trips, type Traveler } from './Trips'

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
  const listRef = useRef<HTMLUListElement>(null)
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
        <ul className="place-list reveal" ref={listRef}>
          {ranked.slice(0, SHOW).map((p) => {
            const open = isOpenAt(p.openingHours, now)
            const selected = p.id === props.selectedPlaceId
            return (
              <li key={p.id} className={selected ? 'open' : ''}>
                <button
                  type="button"
                  className={`place ${selected ? 'selected' : ''}`}
                  aria-expanded={selected}
                  onClick={() => props.onSelectPlace(p.id)}
                >
                  <span className="place-dot" style={{ background: CATEGORY_COLORS[p.category] }} aria-hidden="true" />
                  <span className="place-body">
                    <span className="place-name">{p.name}</span>
                    <span className="place-meta">
                      {open && <span className="open-now">Open now</span>}
                      {describe(p)}
                      {p.address ? `, ${p.address}` : ''}
                    </span>
                  </span>
                  <span className="place-dist">{formatDistance(p.distanceM)}</span>
                </button>
                {selected && (
                  <Trips
                    to={p.location}
                    people={props.people}
                    mode={mode ?? defaultMode(props.people.map((x) => distanceMeters(x, p.location)))}
                    onMode={setMode}
                  />
                )}
              </li>
            )
          })}
          {places.length > SHOW && (
            <li className="muted small more">
              Showing the top {SHOW} of {places.length}.
            </li>
          )}
        </ul>
      )}
      <p className="credit">Place data © OpenStreetMap contributors</p>
    </section>
  )
}
