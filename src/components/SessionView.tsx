import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AddPersonForm } from './AddPersonForm'
import { InviteButton } from './InviteButton'
import { MeetMap } from './MeetMap'
import { PlacesPanel } from './PlacesPanel'
import { distanceMeters, formatDistance, planMeeting, type SearchArea } from '../lib/geo'
import { CATEGORIES, findPlaces, findPlacesOrWiden, type CategoryId, type Place } from '../lib/places'
import { me, store, MAX_PARTICIPANTS, type Session } from '../lib/store'
import { colorFor } from '../lib/colors'
import type { AddressSuggestion } from '../lib/geocode'
import { customPlace, pickToPlace, shortlist, toPicked } from '../lib/picks'

interface Props {
  sessionId: string
  onHome: () => void
}

/** If the middle itself has fewer places than this, search wider circles. */
const MIN_RESULTS = 8
const WIDEN_STEPS_M = [2000, 3000, 4500]

/** True on phone-sized screens, where the layout becomes one scrolling page. */
function usePhoneLayout() {
  const query = '(max-width: 820px)'
  const [phone, setPhone] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setPhone(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return phone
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
  const [placesSlow, setPlacesSlow] = useState(false)
  const [retry, setRetry] = useState(0)
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null)
  const [custom, setCustom] = useState<Place | null>(null)
  const [tab, setTab] = useState<'people' | 'places'>('people')
  const [searchedArea, setSearchedArea] = useState<SearchArea | null>(null)
  const [mapExpanded, setMapExpanded] = useState(false)
  const phone = usePhoneLayout()
  const scrollRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLElement>(null)

  useEffect(() => {
    // Braces matter: scrollTo() returns a Promise in newer browsers, and an
    // effect must not return anything but a cleanup function.
    if (!phone) {
      scrollRef.current?.scrollTo({ top: 0 })
      return
    }
    // On phones the whole page scrolls. If the tabs are stuck to the top,
    // bring the start of the new tab's content into view.
    const tabs = tabsRef.current
    const header = document.querySelector('.side-header')
    if (!tabs || !header) return
    const stuckAt = header.getBoundingClientRect().height
    if (tabs.getBoundingClientRect().top <= stuckAt + 1) {
      const contentTop = window.scrollY + (scrollRef.current?.getBoundingClientRect().top ?? 0) - stuckAt - tabs.offsetHeight
      window.scrollTo({ top: Math.max(0, contentTop) })
    }
  }, [tab, phone])

  // A full-screen map should not let the page scroll underneath it.
  useEffect(() => {
    if (!mapExpanded) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMapExpanded(false)
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [mapExpanded])
  useEffect(() => {
    if (!phone) setMapExpanded(false)
  }, [phone])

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
  const travelers = useMemo(() => people.map((p, i) => ({ name: p.name, lat: p.lat, lng: p.lng, color: colorFor(i) })), [people])
  const plan = useMemo(
    () => (people.length ? planMeeting(people.map((p) => ({ lat: p.lat, lng: p.lng })), nearbyRadius ?? undefined) : null),
    [people, nearbyRadius],
  )

  // The shortlist, with each pick as a Place: the search result when it's in
  // the current results (it has hours), otherwise rebuilt from the vote.
  const picks = useMemo(() => {
    if (!plan) return []
    const found = new Map(places.map((p) => [p.id, p]))
    const who = new Map(people.map((p, i) => [p.id, { id: p.id, name: p.name, color: colorFor(i) }]))
    return shortlist(session?.votes ?? [], people).map((pk) => ({
      place: found.get(pk.id) ?? (custom?.id === pk.id ? custom : pickToPlace(pk, plan.midpoint)),
      voters: pk.voters.map((id) => who.get(id)!),
    }))
  }, [session, people, places, plan, custom])

  // Everything the map shows: the search results, plus picks and a searched
  // place that aren't among them.
  const mapPlaces = useMemo(() => {
    if (people.length < 2) return []
    const ids = new Set(places.map((p) => p.id))
    const extra = [...picks.map((pk) => pk.place), ...(custom ? [custom] : [])].filter((p) => {
      if (ids.has(p.id)) return false
      ids.add(p.id)
      return true
    })
    return extra.length ? [...places, ...extra] : places
  }, [places, picks, custom, people.length])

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
      setSearchedArea(null)
      return
    }
    const ctrl = new AbortController()
    setPlacesLoading(true)
    setPlacesError(null)
    setPlacesSlow(false)
    const slowTimer = window.setTimeout(() => setPlacesSlow(true), 5000)
    const t = window.setTimeout(async () => {
      try {
        let area: SearchArea = plan.area
        let found: Place[]
        if (nearbyRadius === null) {
          // Suburbs often have nothing right at the middle, so the same request
          // also fetches a wider circle to fall back on.
          const reach =
            area.kind === 'circle' ? area.radiusM : Math.max(...area.ring.map((p) => distanceMeters(p, plan.midpoint)))
          const steps = WIDEN_STEPS_M.filter((r) => r > reach)
          ;({ area, places: found } = await findPlacesOrWiden(area, plan.midpoint, categories, MIN_RESULTS, steps, ctrl.signal))
        } else {
          found = await findPlaces(area, plan.midpoint, categories, ctrl.signal)
        }
        setPlaces(found)
        setSearchedArea(area)
      } catch (err) {
        if (!ctrl.signal.aborted)
          setPlacesError(err instanceof Error && err.name !== 'TypeError' ? err.message : 'The places service is busy right now.')
      } finally {
        window.clearTimeout(slowTimer)
        if (!ctrl.signal.aborted) {
          setPlacesLoading(false)
          setPlacesSlow(false)
        }
      }
    }, 400)
    return () => {
      ctrl.abort()
      window.clearTimeout(t)
      window.clearTimeout(slowTimer)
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

  // With everything showing, a tap picks just that kind. Tapping the only kind
  // left shows everything again, so the list is never empty.
  const toggleCategory = (id: CategoryId) =>
    setCategories((cs) => {
      if (cs.length === CATEGORIES.length) return [id]
      if (cs.length === 1 && cs[0] === id) return CATEGORIES.map((c) => c.id)
      return cs.includes(id) ? cs.filter((c) => c !== id) : [...cs, id]
    })

  const selectPlace = (id: string | null) => {
    setSelectedPlaceId(id)
  }

  // Picking from the list opens everyone's trips right there, so the page
  // stays put; tapping the open place again closes it.
  const selectPlaceFromList = (id: string) => setSelectedPlaceId((cur) => (cur === id ? null : id))
  const chooseCustom = (s: AddressSuggestion | null) => {
    if (!s || !plan) {
      setCustom(null)
      setSelectedPlaceId((cur) => (cur?.startsWith('custom:') ? null : cur))
      return
    }
    const p = customPlace(s, plan.midpoint)
    setCustom(p)
    setSelectedPlaceId(p.id)
  }

  const toggleVote = async (p: Place) => {
    if (!myId) return
    await store.toggleVote(sessionId, myId, p.id, toPicked(p))
    await refresh()
  }

  const closePlace = (id: string) => setSelectedPlaceId((cur) => (cur === id ? null : cur))

  // The browser tab shows which meetup this is.
  const meetupTitle = session?.title
  useEffect(() => {
    document.title = meetupTitle ? `${meetupTitle} | Midwaze` : 'Midwaze'
    return () => {
      document.title = 'Midwaze: closer to everyone at once'
    }
  }, [meetupTitle])

  // Old ?s=<id> links: once we know the room code, show the short /1234 address instead.
  const roomCode = session?.code
  useEffect(() => {
    if (roomCode && /[?&]s=/.test(window.location.search)) window.history.replaceState(null, '', `/${roomCode}`)
  }, [roomCode])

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
                : 'The link may be wrong, or nobody joined within 5 minutes and the empty meetup was removed.'
              : 'Check your connection and try again.'}
          </p>
          <button className="btn-primary" onClick={onHome}>
            Start a new meetup
          </button>
        </div>
      </div>
    )
  }

  const iAmIn = !!myId && people.some((p) => p.id === myId)

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="side-header">
          <button className="brand" onClick={onHome} aria-label="Midwaze home">
            Midwaze
          </button>
          <InviteButton code={session?.code} title={session?.title || 'Meet in the middle'} />
        </header>
        <div className="title-row">
          <h1
            className={`session-title ${(session?.title?.length ?? 0) > 22 ? 'long' : ''}`}
            title={session?.title ?? undefined}
          >
            {session?.title || 'Meet in the middle'}
          </h1>
        </div>
        {store.mode === 'local' && (
          <p className="demo-note">
            Demo mode: no Supabase keys are set, so this meetup lives in this browser only. See the README to turn on shared links.
          </p>
        )}

        <nav className="tabs" aria-label="Panels" role="tablist" ref={tabsRef}>
          <button role="tab" aria-selected={tab === 'people'} className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>
            People <span key={people.length} className="count pop">{people.length}</span>
          </button>
          <button role="tab" aria-selected={tab === 'places'} className={tab === 'places' ? 'on' : ''} onClick={() => setTab('places')} disabled={people.length < 2}>
            Places {people.length >= 2 && !placesLoading && <span key={places.length} className="count pop">{places.length}</span>}
          </button>
        </nav>

        <div className="side-scroll" ref={scrollRef}>
          <div className={`tab-pane ${tab === 'people' ? 'show' : ''}`}>
            <section className="panel-section">
              <div className="section-head">
                <h2>Who's coming</h2>
              </div>
              {people.length === 0 && (
                <p className="empty">Nobody has added an address yet.</p>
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
                <button className="btn-primary wide" onClick={() => setTab('places')}>
                  See places in the middle
                </button>
              </section>
            )}
          </div>

          <div className={`tab-pane ${tab === 'places' ? 'show' : ''}`}>
            {plan && people.length > 1 ? (
              <PlacesPanel
                area={searchedArea ?? plan.area}
                categories={categories}
                onToggleCategory={toggleCategory}
                nearbyRadius={nearbyRadius}
                onNearbyRadius={setNearbyRadius}
                places={places}
                people={travelers}
                loading={placesLoading}
                slow={placesSlow}
                error={placesError}
                onRetry={() => setRetry((r) => r + 1)}
                selectedPlaceId={selectedPlaceId}
                onSelectPlace={selectPlaceFromList}
                midpoint={plan.midpoint}
                custom={custom}
                onCustom={chooseCustom}
                picks={picks}
                voting={session?.votes === undefined ? 'off' : iAmIn ? 'on' : 'join'}
                myId={myId}
                onVote={toggleVote}
              />
            ) : (
              <p className="empty">Add at least two people to find places in the middle.</p>
            )}
          </div>
        </div>
      </aside>

      <main className={`map-wrap ${mapExpanded ? 'expanded' : ''}`}>
        <MeetMap
          people={people}
          plan={plan}
          area={searchedArea ?? plan?.area}
          touchScroll={phone}
          expanded={mapExpanded}
          places={mapPlaces}
          selectedPlaceId={selectedPlaceId}
          onSelectPlace={selectPlace}
          onClosePlace={closePlace}
        />
        {phone && (
          <button
            className="map-expand"
            onClick={() => setMapExpanded((v) => !v)}
            aria-label={mapExpanded ? 'Close full-screen map' : 'Open full-screen map'}
          >
            {mapExpanded ? 'Close' : 'Full map'}
          </button>
        )}
        {people.length < 2 && !mapExpanded && (
          <div className="map-hint">
            {people.length === 0 ? 'Add the first address to get started' : 'Invite a friend to add their address'}
          </div>
        )}
      </main>
    </div>
  )
}
