import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CODE_PATTERN, store, type CreatedSession } from '../lib/store'
import { LandingMap } from './LandingMap'

type Mode = 'closed' | 'name' | 'code'

interface Props {
  onCreated: (created: CreatedSession) => void
  onJoined: (code: string, id: string) => void
  /** Shown above the headline, e.g. when a room code didn't match anything. */
  notice?: string | null
}

export function Landing({ onCreated, onJoined, notice }: Props) {
  // The form starts as one button. It opens into a name field, or a code field.
  const [mode, setMode] = useState<Mode>('closed')
  const [title, setTitle] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shaking, setShaking] = useState(false)
  // Label swaps only animate once someone has touched the form, not on page load.
  const [touched, setTouched] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const [labelWidth, setLabelWidth] = useState<number | null>(null)

  const label = busy
    ? mode === 'code'
      ? 'Joining'
      : 'Starting'
    : mode === 'code'
      ? 'Join'
      : mode === 'name' && title.trim()
        ? 'Start'
        : 'Start a meetup'

  // The button eases between label widths instead of jumping.
  // Re-measures whenever the label's size changes, including when the web font
  // finishes loading after the first paint (slow on phones).
  useLayoutEffect(() => {
    const el = labelRef.current
    if (!el) return
    setLabelWidth(el.offsetWidth)
    const ro = new ResizeObserver(() => setLabelWidth(el.offsetWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [label])

  const buttonRef = useRef<HTMLButtonElement>(null)
  // Focus the field as soon as it exists, so nothing typed goes to the button.
  useEffect(() => {
    if (mode !== 'closed') inputRef.current?.focus()
  }, [mode])

  const openAs = (next: Mode) => {
    setTouched(true)
    setMode(next)
    setError(null)
  }

  const close = () => {
    setError(null)
    setMode('closed')
    buttonRef.current?.focus()
  }

  const reject = (message: string) => {
    setError(message)
    setShaking(true)
    inputRef.current?.focus()
    // A wrong code is selected, so typing again replaces it.
    if (mode === 'code') inputRef.current?.select()
  }

  const join = async (value: string) => {
    if (!CODE_PATTERN.test(value)) return reject('Enter all 4 digits of the room code.')
    setBusy(true)
    setError(null)
    try {
      const id = await store.resolveCode(value)
      if (id) return onJoined(value, id)
      setBusy(false)
      reject(`No meetup has the code ${value}. Check it with whoever sent it.`)
    } catch (err) {
      setBusy(false)
      reject(err instanceof Error ? err.message : 'Could not look up that code.')
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (mode === 'closed') return openAs('name')
    if (mode === 'code') return join(code)
    const name = title.trim()
    if (!name) return reject('Give it a name first, like Friday dinner.')
    setBusy(true)
    setError(null)
    try {
      onCreated(await store.createSession(name))
    } catch (err) {
      setBusy(false)
      reject(err instanceof Error ? err.message : 'Could not start a meetup.')
    }
  }

  const value = mode === 'code' ? code : title
  const collapseIfEmpty = (e: React.FocusEvent<HTMLInputElement>) => {
    const next = e.relatedTarget as Node | null
    if (!value && !error && !e.currentTarget.form?.parentElement?.contains(next)) setMode('closed')
  }

  return (
    <div className="landing">
      <div className="landing-top">
        <header className="topbar">
          <span className="logo">
            <svg className="logo-mark" viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" fill="#343434" />
              <path d="M5 9h22M5 23h22" stroke="#fff" strokeWidth="2" />
              <circle cx="16" cy="16" r="5" fill="#e43424" />
            </svg>
            Midwaze
          </span>
        </header>
        <section className="hero">

          <div className="hero-main">
            {notice && (
              <p className="notice" role="alert">
                {notice}
              </p>
            )}
            <h1 className="headline">
              <span className="headline-line enter" style={{ '--i': 0 } as React.CSSProperties}>
                Closer to <em>everyone</em>
              </span>
              <span className="headline-line enter" style={{ '--i': 1 } as React.CSSProperties}>
                at once.
              </span>
            </h1>
            <p className="lede enter" style={{ '--i': 2 } as React.CSSProperties}>
              Midwaze finds the midway between everyone’s addresses and shows the restaurants, cafés and things to do
              around it.
            </p>

            <div className="start enter" style={{ '--i': 3 } as React.CSSProperties}>
              <form onSubmit={submit} className={`start-form ${mode !== 'closed' ? 'open' : ''}`} noValidate>
                <div
                  className={`start-field ${shaking ? 'shake' : ''} ${error ? 'invalid' : ''}`}
                  onAnimationEnd={(e) => e.animationName === 'shake' && setShaking(false)}
                >
                  {mode !== 'closed' && (
                    <input
                      key={mode}
                      ref={inputRef}
                      className={mode === 'code' ? 'code-input' : undefined}
                      type="text"
                      value={value}
                      placeholder={mode === 'code' ? '4-digit code' : 'Name it, like Friday dinner'}
                      maxLength={mode === 'code' ? 4 : 40}
                      inputMode={mode === 'code' ? 'numeric' : 'text'}
                      autoComplete="off"
                      enterKeyHint="go"
                      aria-label={mode === 'code' ? 'Room code' : 'Meetup name'}
                      aria-invalid={!!error}
                      aria-describedby={error ? 'start-error' : undefined}
                      onChange={(e) => {
                        setError(null)
                        if (mode === 'code') {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 4)
                          setCode(digits)
                          if (digits.length === 4) void join(digits)
                        } else {
                          setTitle(e.target.value)
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') close()
                      }}
                      onBlur={collapseIfEmpty}
                    />
                  )}
                </div>
                <button
                  ref={buttonRef}
                  className="btn-start"
                  disabled={busy}
                  style={labelWidth ? ({ '--label-w': `${labelWidth}px` } as React.CSSProperties) : undefined}
                >
                  <span key={label} ref={labelRef} className={touched ? 'swap' : undefined}>
                    {label}
                  </span>
                </button>
              </form>
              <p id="start-error" className="start-error" role="alert">
                {error}
              </p>
              <button
                type="button"
                className="link-subtle"
                onClick={() => {
                  setCode('')
                  openAs(mode === 'code' ? 'name' : 'code')
                }}
              >
                <span key={mode === 'code' ? 'new' : 'code'} className={touched ? 'swap' : undefined}>
                  {mode === 'code' ? 'Start a new meetup instead' : 'Have a room code?'}
                </span>
              </button>
            </div>
          </div>
          <LandingMap />
        </section>
      </div>

      <section className="how" id="how">
        <h2 className="section-title">How it works</h2>
        <ul className="how-list">
          <li>Start a meetup and add your address.</li>
          <li>Send friends the link, or the 4-digit room code.</li>
          <li>Midwaze finds the midway point that’s fairest for everyone.</li>
          <li>Pick a restaurant, café or thing to do near it.</li>
        </ul>
      </section>
    </div>
  )
}
