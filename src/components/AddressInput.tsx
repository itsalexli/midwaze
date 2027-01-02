import { useEffect, useId, useRef, useState } from 'react'
import { searchAddresses, type AddressSuggestion } from '../lib/geocode'
import type { LatLng } from '../lib/geo'

interface Props {
  value: AddressSuggestion | null
  onChange: (value: AddressSuggestion | null) => void
  near?: LatLng
  placeholder?: string
  /** What a screen reader calls the box. */
  label?: string
}

/** A search-as-you-type address box with keyboard support, like Google Maps'. */
export function AddressInput({ value, onChange, near, placeholder, label }: Props) {
  const [text, setText] = useState(value?.label ?? '')
  const [results, setResults] = useState<AddressSuggestion[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)

  // Follow the value when the parent sets it (a pick, "use my location", or a reset).
  useEffect(() => {
    if (value) setText(value.label)
  }, [value])

  useEffect(() => {
    if (value && text === value.label) return
    const q = text.trim()
    if (q.length < 3) {
      setResults([])
      setLoading(false)
      return
    }
    const ctrl = new AbortController()
    setLoading(true)
    const t = window.setTimeout(async () => {
      try {
        const r = await searchAddresses(q, { near, signal: ctrl.signal })
        setResults(r)
        setActive(r.length ? 0 : -1)
        setError(null)
      } catch (e) {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : 'Address search failed')
      } finally {
        if (!ctrl.signal.aborted) setLoading(false)
      }
    }, 250)
    return () => {
      ctrl.abort()
      window.clearTimeout(t)
    }
    // `near` only biases results; re-searching when it changes would flicker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, value])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const choose = (s: AddressSuggestion) => {
    onChange(s)
    setText(s.label)
    setOpen(false)
    setResults([])
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || results.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => (i + 1) % results.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (i - 1 + results.length) % results.length)
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault()
      choose(results[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const showList = open && text.trim().length >= 3 && !(value && text === value.label)

  return (
    <div className="address" ref={wrapRef}>
      <div className="address-field">
        <svg className="address-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" />
        </svg>
        <input
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={placeholder ?? 'Start typing an address'}
          aria-label={label ?? 'Address'}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(true)
            if (value) onChange(null)
          }}
          onFocus={(e) => {
            setOpen(true)
            // Phones: once the keyboard is up, lift the box so the suggestions show above it.
            if (window.matchMedia('(pointer: coarse)').matches) {
              const el = e.currentTarget
              window.setTimeout(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300)
            }
          }}
          onKeyDown={onKeyDown}
        />
        {loading && <span className="spinner" aria-label="Searching" />}
      </div>
      {showList && (
        <ul className="suggestions" id={listId} role="listbox">
          {results.map((s, i) => (
            <li
              key={s.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault()
                choose(s)
              }}
            >
              <span className="s-title">{s.title}</span>
              {s.subtitle && <span className="s-sub">{s.subtitle}</span>}
            </li>
          ))}
          {!loading && results.length === 0 && !error && <li className="s-empty">No matches yet. Keep typing.</li>}
          {error && <li className="s-empty s-error">{error}</li>}
          <li className="s-credit">Search by Photon, © OpenStreetMap</li>
        </ul>
      )}
    </div>
  )
}
