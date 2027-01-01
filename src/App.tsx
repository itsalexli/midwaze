import { useCallback, useEffect, useState } from 'react'
import { Landing } from './components/Landing'
import { SessionView } from './components/SessionView'
import { CODE_PATTERN, store, type CreatedSession } from './lib/store'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Route = { kind: 'home' } | { kind: 'session'; id: string } | { kind: 'code'; code: string }

/** Meetups live at /1234 (their room code). Older links use ?s=<id>. */
function readRoute(): Route {
  const m = window.location.pathname.match(/^\/(\d{4})\/?$/)
  if (m) return { kind: 'code', code: m[1] }
  const id = new URLSearchParams(window.location.search).get('s')
  if (id && UUID.test(id)) return { kind: 'session', id }
  return { kind: 'home' }
}

// Remembers which meetup a code opened, so a refresh doesn't look it up again.
const codeCache = {
  get: (code: string) => sessionStorage.getItem(`midwaze:code:${code}`),
  set: (code: string, id: string) => sessionStorage.setItem(`midwaze:code:${code}`, id),
}

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute)
  const [resolved, setResolved] = useState<{ code: string; id: string } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    const onPop = () => setRoute(readRoute())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const navigate = useCallback((path: string, replace = false) => {
    window.history[replace ? 'replaceState' : 'pushState'](null, '', path)
    setRoute(readRoute())
  }, [])

  // Turn /1234 into a meetup.
  const code = route.kind === 'code' ? route.code : null
  useEffect(() => {
    if (!code || resolved?.code === code) return
    const cached = codeCache.get(code)
    if (cached) {
      setResolved({ code, id: cached })
      return
    }
    let cancelled = false
    store
      .resolveCode(code)
      .then((id) => {
        if (cancelled) return
        if (id) {
          codeCache.set(code, id)
          setResolved({ code, id })
        } else {
          setNotice(`No meetup has the code ${code}. Check the number with whoever sent it.`)
          navigate('/', true)
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setNotice(err instanceof Error ? err.message : 'Could not open that meetup.')
        navigate('/', true)
      })
    return () => {
      cancelled = true
    }
  }, [code, resolved, navigate])

  const onCreated = ({ id, code }: CreatedSession) => {
    setNotice(null)
    if (code && CODE_PATTERN.test(code)) {
      codeCache.set(code, id)
      setResolved({ code, id })
      navigate(`/${code}`)
    } else {
      navigate(`/?s=${id}`)
    }
  }

  const onJoined = (code: string, id: string) => {
    setNotice(null)
    codeCache.set(code, id)
    setResolved({ code, id })
    navigate(`/${code}`)
  }

  const home = () => navigate('/')

  if (route.kind === 'session') return <SessionView key={route.id} sessionId={route.id} onHome={home} />
  if (route.kind === 'code') {
    if (resolved?.code === route.code) return <SessionView key={resolved.id} sessionId={resolved.id} onHome={home} />
    return (
      <div className="route-loading" role="status">
        <span className="spinner big" aria-hidden="true" />
        <span>Opening meetup {route.code}</span>
      </div>
    )
  }
  return <Landing onCreated={onCreated} onJoined={onJoined} notice={notice} />
}
