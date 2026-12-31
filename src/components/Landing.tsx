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
      <section className="hero dark">
        <header className="topbar">
          <span className="logo">Midway.</span>
          <a href="#how" className="topbar-link">
            How it works ▾
          </a>
          <a href="#start" className="topbar-link">
            Let’s go
          </a>
        </header>

        <h1 className="mega" aria-label="Meet in the middle">
          <span className="mega-line">Meet</span>
          <span className="mega-line indent">
            <span className="rule" aria-hidden="true" /> in the
          </span>
          <span className="mega-line">
            Middle <span className="rule" aria-hidden="true" />
          </span>
          <span className="sticker" aria-hidden="true">
            Fair spot
          </span>
        </h1>

        <div className="hero-foot">
          <p>
            Finding the fairest
            <br />
            spot between friends
          </p>
          <p className="right">
            Restaurants
            <br />
            Cafés
            <br />
            Things to do
          </p>
        </div>
      </section>

      <section className="start light" id="start">
        <p className="eyebrow">New meetup</p>
        <form onSubmit={start} className="start-form">
          <input
            type="text"
            placeholder="Name it (optional), e.g. Friday dinner"
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Meetup name"
          />
          <button className="btn-primary" disabled={busy}>
            {busy ? 'Starting…' : 'Start a meetup →'}
          </button>
        </form>
        {error && <p className="form-error">{error}</p>}
      </section>

      <section className="how" id="how">
        <h2 className="section-mega">How it works</h2>
        <ol className="how-list">
          <li>
            <span className="how-n">01</span>
            <span className="how-t">Start a meetup and add your address</span>
          </li>
          <li>
            <span className="how-n">02</span>
            <span className="how-t">Send the link so friends add theirs</span>
          </li>
          <li>
            <span className="how-n">03</span>
            <span className="how-t">We connect the dots and find the fairest middle</span>
          </li>
          <li>
            <span className="how-n">04</span>
            <span className="how-t">Pick a restaurant, café or thing to do right there</span>
          </li>
        </ol>
      </section>
    </div>
  )
}
