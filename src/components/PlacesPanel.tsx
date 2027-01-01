import { useEffect, useMemo, useState } from 'react'
import { CATEGORIES, type CategoryId, type Place, describe } from '../lib/places'
import { formatDistance, type LatLng, type SearchArea } from '../lib/geo'
import { CATEGORY_COLORS } from '../lib/colors'
import { isOpenAt } from '../lib/hours'
import { rankPlaces, type SortMode } from '../lib/rank'

interface Props {
  area: SearchArea
  categories: CategoryId[]
  onToggleCategory: (id: CategoryId) => void
  nearbyRadius: number | null
  onNearbyRadius: (r: number | null) => void
  places: Place[]
  /** Everyone's address, to rank places by the longest trip anyone makes. */
  people: LatLng[]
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

/** Extra context under the search picker, or null when the picker already says it all. */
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
  // "Open now" labels refresh every minute.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(t)
  }, [])
  const counts = new Map<CategoryId, number>()
  for (const p of places) counts.set(p.category, (counts.get(p.category) ?? 0) + 1)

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
              {on && counts.get(c.id) ? <span className="chip-n">{counts.get(c.id)}</span> : null}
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
      {areaNote(area) && <p className="muted small area-note">{areaNote(area)}</p>}
      <div className="area-row sort-row">
        <label className="muted small" htmlFor="sort-select">
          Sort
        </label>
        <select id="sort-select" value={sort} onChange={(e) => setSort(e.target.value as SortMode)}>
          <option value="best">Fairest for everyone</option>
          <option value="closest">Closest to the midway</option>
        </select>
      </div>
      <p className="muted small area-note">
        {sort === 'best'
          ? 'Distances show the longest trip anyone in the group would make.'
          : 'Distances are from the midway.'}
      </p>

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
        <ul className="place-list reveal">
          {ranked.slice(0, SHOW).map((p) => {
            const open = isOpenAt(p.openingHours, now)
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className={`place ${p.id === props.selectedPlaceId ? 'selected' : ''}`}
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
                  <span className="place-dist">{formatDistance(sort === 'best' ? p.worstTripM : p.distanceM)}</span>
                </button>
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
