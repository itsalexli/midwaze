import { useEffect, useState } from 'react'
import { Landing } from './components/Landing'
import { SessionView } from './components/SessionView'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function readSessionId(): string | null {
  const id = new URLSearchParams(window.location.search).get('s')
  return id && UUID.test(id) ? id : null
}

export default function App() {
  const [sessionId, setSessionId] = useState(readSessionId)

  useEffect(() => {
    const onPop = () => setSessionId(readSessionId())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const go = (id: string | null) => {
    const url = id ? `${window.location.pathname}?s=${id}` : window.location.pathname
    window.history.pushState(null, '', url)
    setSessionId(id)
  }

  return sessionId ? (
    <SessionView key={sessionId} sessionId={sessionId} onHome={() => go(null)} />
  ) : (
    <Landing onCreated={go} />
  )
}
