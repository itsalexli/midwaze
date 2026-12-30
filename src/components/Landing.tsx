import { useState } from 'react'
import { store } from '../lib/store'

export function Landing({ onCreated }: { onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const start = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onCreated(await store.createSession(title.trim() || null))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start a meetup.')
      setBusy(false)
    }
  }

  return (
    <div className="landing">
      <div className="landing-bg" aria-hidden="true">
        <svg viewBox="0 0 600 400" preserveAspectRatio="xMidYMid slice">
          <polygon points="120,90 500,140 380,330" className="lb-shape" />
          <line x1="120" y1="90" x2="335" y2="185" className="lb-line l1" />
          <line x1="500" y1="140" x2="335" y2="185" className="lb-line l2" />
          <line x1="380" y1="330" x2="335" y2="185" className="lb-line l3" />
          <circle cx="120" cy="90" r="11" className="lb-dot d1" />
          <circle cx="500" cy="140" r="11" className="lb-dot d2" />
          <circle cx="380" cy="330" r="11" className="lb-dot d3" />
          <circle cx="335" cy="185" r="15" className="lb-mid" />
        </svg>
      </div>
      <div className="landing-card">
        <div className="brand big">
          <span className="brand-mark">◆</span> Midway
        </div>
        <h1>Meet in the middle.</h1>
        <p className="lede">
          Everyone drops in their address. Midway connects the dots, finds the fairest spot between you, and shows the
          restaurants, cafés and things to do right there.
        </p>
        <form onSubmit={start} className="start-form">
          <input
            type="text"
            placeholder="Name your meetup (optional), e.g. Friday dinner"
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button className="btn-primary" disabled={busy}>
            {busy ? 'Starting…' : 'Start a meetup'}
          </button>
        </form>
        {error && <p className="form-error">{error}</p>}
        <ol className="steps">
          <li>
            <b>1</b> Start a meetup and add your address
          </li>
          <li>
            <b>2</b> Send the link so friends add theirs
          </li>
          <li>
            <b>3</b> Pick a place in the middle
          </li>
        </ol>
      </div>
    </div>
  )
}
