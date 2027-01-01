import { useRef, useState } from 'react'
import { store } from '../lib/store'

export function Landing({ onCreated }: { onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The form starts as a single button and slides open into a name field.
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const phone = typeof window !== 'undefined' && window.innerWidth < 640

  const openField = () => {
    setOpen(true)
    // Focus after the field has started to grow, so the caret lands inside it.
    window.setTimeout(() => inputRef.current?.focus(), 60)
  }

  const start = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!open) {
      openField()
      return
    }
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
          <a
            href="#start"
            className="topbar-link"
            onClick={(e) => {
              e.preventDefault()
              openField()
            }}
          >
            Let’s go
          </a>
        </header>

        <div className="hero-main">
          <h1 className="headline">
            Closer to everyone at once.
            <span className="sticker" aria-hidden="true">
              Fair spot
            </span>
          </h1>

          <form onSubmit={start} className={`start-form ${open ? 'open' : ''}`} id="start">
            <div className="start-field">
              <input
                ref={inputRef}
                type="text"
                placeholder={phone ? 'Name it (optional)' : 'Name it (optional), e.g. Friday dinner'}
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !title) setOpen(false)
                }}
                onBlur={(e) => {
                  // Fold back into the button if they click away without typing.
                  if (!title && !e.currentTarget.form?.contains(e.relatedTarget as Node | null)) setOpen(false)
                }}
                aria-label="Meetup name"
                tabIndex={open ? 0 : -1}
              />
            </div>
            <button className="btn-start" disabled={busy}>
              {busy ? 'Starting…' : title.trim() ? 'Search →' : 'Start a meetup →'}
            </button>
          </form>
          {error && <p className="form-error">{error}</p>}
        </div>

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
