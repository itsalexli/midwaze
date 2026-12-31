import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AddPersonForm } from './AddPersonForm'
import { MeetMap } from './MeetMap'
import { PlacesPanel } from './PlacesPanel'
import { formatDistance, planMeeting } from '../lib/geo'
import { findPlaces, type CategoryId, type Place } from '../lib/places'
import { me, store, MAX_PARTICIPANTS, type Session } from '../lib/store'
import { colorFor } from '../lib/colors'
import type { AddressSuggestion } from '../lib/geocode'

interface Props {
  sessionId: string
  onHome: () => void
}

export function SessionView({ sessionId, onHome }: Props) {
  const [session, setSession] = useState<Session | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading')
  const [myId, setMyId] = useState(() => me.get(sessionId))

  const [categories, setCategories] = useState<CategoryId[]>(['restaurant', 'cafe', 'fun'])
  const [nearbyRadius, setNearbyRadius] = useState<number | null>(null)
  const [places, setPlaces] = useState<Place[]>([])
  const [placesLoading, setPlacesLoading] = useState(false)
  const [placesError, setPlacesError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [tab, setTab] = useState<'people' | 'places'>('people')
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Braces matter: scrollTo() returns a Promise in newer browsers, and an
    // effect must not return anything but a cleanup function.
    scrollRef.current?.scrollTo({ top: 0 })
  }, [tab])

  const refresh = useCallback(async () => {
    try {
      const s = await store.getSession(sessionId)
      setSession(s)
      setLoadState(s ? 'ready' : 'missing')
    } catch {
      setLoadState((prev) => (prev === 'ready' ? prev : 'error'))
    }
  }, [sessionId])

  useEffect(() => {
    void refresh()
    return store.subscribe(sessionId, () => void refresh())
  }, [sessionId, refresh])

  const people = useMemo(() => session?.participants ?? [], [session])
  const plan = useMemo(
    () => (people.length ? planMeeting(people.map((p) => ({ lat: p.lat, lng: p.lng })), nearbyRadius ?? undefined) : null),
    [people, nearbyRadius],
  )

  // A stable key for the search, so it only reruns when the area or the filters really change.
  const searchKey = useMemo(() => {
    if (!plan || people.length < 2) return null
    const a = plan.area
    const where =
      a.kind === 'circle'
        ? `c:${a.center.lat.toFixed(5)},${a.center.lng.toFixed(5)},${Math.round(a.radiusM)}`
        : `p:${a.ring.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';')}`
    return `${where}|${[...categories].sort().join(',')}|${retry}`
  }, [plan, people.length, categories, retry])

  useEffect(() => {
    if (!searchKey || !plan) {
      setPlaces([])
      return
    }
    const ctrl = new AbortController()
    setPlacesLoading(true)
    setPlacesError(null)
    const t = window.setTimeout(async () => {
      try {
        const found = await findPlaces(plan.area, plan.midpoint, categories, ctrl.signal)
        setPlaces(found)
      } catch (err) {
        if (!ctrl.signal.aborted)
          setPlacesError(err instanceof Error && err.name !== 'TypeError' ? err.message : 'The places service is busy right now.')
      } finally {
        if (!ctrl.signal.aborted) setPlacesLoading(false)
      }
    }, 400)
    return () => {
      ctrl.abort()
      window.clearTimeout(t)
    }
    // searchKey captures everything that matters in plan and categories.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey])

  const addPerson = async (name: string, address: AddressSuggestion) => {
    const p = await store.addParticipant(sessionId, {
      name,
      label: address.label,
      lat: address.location.lat,
      lng: address.location.lng,
    })
    if (!myId) {
      me.set(sessionId, p.id)
      setMyId(p.id)
    }
    await refresh()
  }

  const removePerson = async (id: string, name: string) => {
    if (!window.confirm(`Remove ${name} from this meetup?`)) return
    await store.removeParticipant(sessionId, id)
    if (id === myId) {
      me.clear(sessionId)
      setMyId(null)
    }
    await refresh()
  }

  const share = async () => {
    const url = window.location.href
    const title = session?.title ?? 'Meet in the middle'
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title, text: 'Add your address so we can find the middle:', url })
        return
      } catch {
        /* fall through to copying */
      }
    }
    await navigator.clipboard.writeText(url)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const toggleCategory = (id: CategoryId) =>
    setCategories((cs) => (cs.includes(id) ? cs.filter((c) => c !== id) : [...cs, id]))

  const selectPlace = (id: string | null) => {
    setSelectedPlaceId(id)
  }

  if (loadState === 'loading') {
    return <div className="center-screen"><span className="spinner big" /></div>
  }
  if (loadState === 'missing' || loadState === 'error') {
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h1>{loadState === 'missing' ? 'Meetup not found' : 'Could not load this meetup'}</h1>
          <p className="muted">
            {loadState === 'missing'
              ? store.mode === 'local'
                ? 'This app is running without Supabase, so meetups are only saved in the browser that made them.'
                : 'The link may be wrong, or the meetup was deleted.'
              : 'Check your connection and try again.'}
          </p>
          <button className="btn-primary" onClick={onHome}>
            Start a new meetup
          </button>
        </div>
      </div>
    )
  }

  const spread = plan && people.length > 1 ? Math.max(...plan.distances) - Math.min(...plan.distances) : 0
  const iAmIn = !!myId && people.some((p) => p.id === myId)

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="side-header">
          <button className="brand" onClick={onHome} aria-label="Midway home">
            Midway.
          </button>
          <button className="btn-share" onClick={share}>
            {copied ? 'Link copied ✓' : 'Invite friends ↗'}
          </button>
        </header>
        <p className="eyebrow side-eyebrow">Meetup</p>
        <h1 className="session-title">{session?.title || 'Meet in the middle'}</h1>
        {store.mode === 'local' && (
          <p className="demo-note">
            Demo mode: no Supabase keys are set, so this meetup lives in this browser only. See the README to turn on shared links.
          </p>
        )}

        <nav className="tabs" aria-label="Panels">
          <button className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>
            People <span className="count">{people.length}</span>
          </button>
          <button className={tab === 'places' ? 'on' : ''} onClick={() => setTab('places')} disabled={people.length < 2}>
            Places {people.length >= 2 && !placesLoading && <span className="count">{places.length}</span>}
          </button>
        </nav>

        <div className="side-scroll" ref={scrollRef}>
          <div className={`tab-pane ${tab === 'people' ? 'show' : ''}`}>
            <section className="panel-section">
              <div className="section-head">
                <h2>Who's coming</h2>
              </div>
              {people.length === 0 && (
                <p className="empty">Nobody yet. Add your address, then invite friends to add theirs.</p>
              )}
              <ul className="people">
                {people.map((p, i) => (
                  <li key={p.id} className="person">
                    <span className="avatar" style={{ background: colorFor(i) }}>
                      {(p.name[0] ?? '?').toUpperCase()}
                    </span>
                    <span className="person-body">
                      <span className="person-name">
                        {p.name}
                        {p.id === myId && <span className="you">you</span>}
                      </span>
                      <span className="person-addr" title={p.label}>
                        {p.label}
                      </span>
                    </span>
                    {plan && people.length > 1 && (
                      <span className="person-dist" title="Straight-line distance to the middle">
                        {formatDistance(plan.distances[i])}
                      </span>
                    )}
                    <button className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => removePerson(p.id, p.name)}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              {people.length < MAX_PARTICIPANTS ? (
                <>
                  <h3 className="add-title">{iAmIn ? 'Add someone else' : people.length ? 'Add your address' : 'Start with your address'}</h3>
                  <AddPersonForm
                    near={plan?.midpoint}
                    onAdd={async (name, addr) => {
                      await addPerson(name, addr)
                      if (people.length + 1 >= 2) setTab('places')
                    }}
                  />
                </>
              ) : (
                <p className="muted small">This meetup is full ({MAX_PARTICIPANTS} people).</p>
              )}
            </section>

            {plan && people.length > 1 && (
              <section className="panel-section middle-card">
                <div className="section-head">
                  <h2>The middle</h2>
                </div>
                <p className="muted small">
                  The point with the least total travel for the group (as the crow flies). The farthest person is{' '}
                  {formatDistance(Math.max(...plan.distances))} away
                  {spread > 200 ? `, and the closest ${formatDistance(Math.min(...plan.distances))}` : ''}.
                </p>
                <button className="btn-primary wide" onClick={() => setTab('places')}>
                  See places in the middle →
                </button>
              </section>
            )}
          </div>

          <div className={`tab-pane ${tab === 'places' ? 'show' : ''}`}>
            {plan && people.length > 1 ? (
              <PlacesPanel
                plan={plan}
                categories={categories}
                onToggleCategory={toggleCategory}
                nearbyRadius={nearbyRadius}
                onNearbyRadius={setNearbyRadius}
                places={places}
                loading={placesLoading}
                error={placesError}
                onRetry={() => setRetry((r) => r + 1)}
                selectedPlaceId={selectedPlaceId}
                onSelectPlace={selectPlace}
              />
            ) : (
              <p className="empty">Add at least two people to find places in the middle.</p>
            )}
          </div>
        </div>
      </aside>

      <main className="map-wrap">
        <MeetMap
          people={people}
          plan={plan}
          places={people.length > 1 ? places : []}
          selectedPlaceId={selectedPlaceId}
          onSelectPlace={selectPlace}
        />
        {people.length < 2 && (
          <div className="map-hint">
            {people.length === 0 ? 'Add the first address to get started' : 'Invite a friend to add their address'}
          </div>
        )}
      </main>
    </div>
  )
}
