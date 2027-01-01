import { useEffect, useRef, useState } from 'react'

/** The room code, big enough to read out, with the short link under it. Both copy on tap. */
export function RoomCode({ code }: { code: string }) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  // Text swaps animate only after the first copy, not when the page loads.
  const [used, setUsed] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const link = `${window.location.host}/${code}`
  const copy = async (what: 'code' | 'link') => {
    const text = what === 'code' ? code : `${window.location.origin}/${code}`
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      window.prompt('Copy this:', text)
      return
    }
    setUsed(true)
    setCopied(what)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(null), 1800)
  }

  return (
    <section className="room" aria-label="Room code">
      <p key={copied === 'code' ? 'done' : 'idle'} className={used ? 'room-label swap' : 'room-label'}>
        {copied === 'code' ? 'Copied' : 'Room code'}
      </p>
      <button className="room-code" onClick={() => copy('code')} title="Copy room code">
        {code}
      </button>
      <button className="room-link" onClick={() => copy('link')} title="Copy link">
        <span key={copied === 'link' ? 'done' : 'idle'} className={used ? 'swap' : undefined}>
          {copied === 'link' ? 'Link copied' : link}
        </span>
      </button>
      <span className="sr-only" role="status">
        {copied ? `${copied === 'code' ? 'Room code' : 'Link'} copied` : ''}
      </span>
    </section>
  )
}
