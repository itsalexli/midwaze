import { useEffect, useRef, useState } from 'react'

interface Props {
  code: string | null | undefined
  title: string
}

/** A check that draws itself, shown after something is copied. */
function Check() {
  return (
    <svg className="check-draw" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 8.5l3.2 3L13 4.5" />
    </svg>
  )
}

function CopyIcon() {
  return (
    <svg className="icon-copy" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="5" y="5" width="8.5" height="8.5" />
      <path d="M3 10.5V2.5h8" />
    </svg>
  )
}

/** "Invite" in the header: opens a panel with the room code and the link. */
export function InviteButton({ code, title }: Props) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const timer = useRef<number | undefined>(undefined)

  const url = code ? `${window.location.origin}/${code}` : window.location.href
  const shortUrl = url.replace(/^https?:\/\//, '')

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async (what: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(what === 'code' ? (code ?? '') : url)
    } catch {
      window.prompt('Copy this:', what === 'code' ? (code ?? '') : url)
      return
    }
    setCopied(what)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(null), 1800)
  }

  const canShare = typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches
  const share = async () => {
    try {
      await navigator.share({ title, text: 'Add your address so we can find the middle.', url })
    } catch {
      /* dismissed */
    }
  }

  return (
    <div className="invite" ref={wrapRef}>
      <button
        ref={buttonRef}
        className="btn-share"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="invite-panel"
      >
        Invite
      </button>
      {open && (
        <div className="invite-panel" id="invite-panel" role="dialog" aria-label="Invite friends">
          {code && (
            <>
              <p className="invite-label">Room code</p>
              <button className="invite-code" onClick={() => copy('code')} aria-label={`Copy room code ${code}`}>
                {code.split('').map((d, i) => (
                  <span key={i} className="digit">
                    {d}
                  </span>
                ))}
                <span className="invite-code-icon">{copied === 'code' ? <Check /> : <CopyIcon />}</span>
              </button>
              <p className="invite-help">Friends can type this on the Midwaze home page.</p>
            </>
          )}
          <p className="invite-label">Link</p>
          <div className="invite-link">
            <span className="invite-url">{shortUrl}</span>
            <button className="invite-copy" onClick={() => copy('link')}>
              <span key={copied === 'link' ? 'done' : 'idle'} className="swap">
                {copied === 'link' ? (
                  <>
                    <Check /> Copied
                  </>
                ) : (
                  'Copy'
                )}
              </span>
            </button>
          </div>
          {canShare && (
            <button className="btn-primary wide" onClick={share}>
              Share
            </button>
          )}
          <span className="sr-only" role="status">
            {copied ? `${copied === 'code' ? 'Code' : 'Link'} copied` : ''}
          </span>
        </div>
      )}
    </div>
  )
}
