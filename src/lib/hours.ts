/**
 * A small reader for OpenStreetMap opening_hours, covering the common forms:
 * "24/7", "Mo-Fr 09:00-17:00; Sa 10:00-14:00", "Tu-Su 11:30-14:30,17:00-22:00",
 * "Mo-Sa 18:00-02:00" (past midnight) and "Su off". Anything it can't read
 * gives null, so the app only claims "Open now" when it's sure.
 */

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const

/** Monday = 0 … Sunday = 6 */
const dayIndex = (d: Date) => (d.getDay() + 6) % 7

function parseDays(spec: string): Set<number> | null {
  const days = new Set<number>()
  for (const part of spec.split(',')) {
    const m = part.trim().match(/^([A-Z][a-z])(?:-([A-Z][a-z]))?$/)
    if (!m) return null
    const a = DAYS.indexOf(m[1] as (typeof DAYS)[number])
    const b = m[2] ? DAYS.indexOf(m[2] as (typeof DAYS)[number]) : a
    if (a < 0 || b < 0) return null
    for (let i = a; ; i = (i + 1) % 7) {
      days.add(i)
      if (i === b) break
    }
  }
  return days
}

type Span = [number, number] // minutes from the start of the day; end may pass 24:00

function parseTimes(spec: string): Span[] | null {
  const spans: Span[] = []
  for (const part of spec.split(',')) {
    const m = part.trim().match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/)
    if (!m) return null
    const start = +m[1] * 60 + +m[2]
    let end = +m[3] * 60 + +m[4]
    if (start > 24 * 60 || end > 48 * 60) return null
    if (end <= start) end += 24 * 60 // runs past midnight
    spans.push([start, end])
  }
  return spans
}

interface Rule {
  days: Set<number>
  spans: Span[] // empty = closed
}

function parse(value: string): Rule[] | 'always' | null {
  const v = value.trim()
  if (v === '24/7') return 'always'
  const rules: Rule[] = []
  for (const raw of v.split(';')) {
    const r = raw.trim()
    if (!r) continue
    // Holidays and seasonal rules are skipped; they don't change an ordinary day.
    if (/^PH\b|^SH\b/.test(r)) continue
    const m = r.match(/^((?:[A-Z][a-z](?:-[A-Z][a-z])?)(?:,(?:[A-Z][a-z](?:-[A-Z][a-z])?))*)?\s*(.*)$/)
    if (!m) return null
    const days = m[1] ? parseDays(m[1]) : new Set([0, 1, 2, 3, 4, 5, 6])
    if (!days) return null
    const rest = m[2].trim()
    if (rest === 'off' || rest === 'closed') {
      rules.push({ days, spans: [] })
      continue
    }
    if (rest === '24/7' || rest === '00:00-24:00') {
      rules.push({ days, spans: [[0, 24 * 60]] })
      continue
    }
    const spans = parseTimes(rest)
    if (!spans) return null
    rules.push({ days, spans })
  }
  return rules.length ? rules : null
}

/** true / false when the hours say so, null when they're missing or too unusual to read. */
export function isOpenAt(value: string | undefined, at: Date): boolean | null {
  if (!value) return null
  const rules = parse(value)
  if (rules === null) return null
  if (rules === 'always') return true
  const today = dayIndex(at)
  const yesterday = (today + 6) % 7
  const minute = at.getHours() * 60 + at.getMinutes()
  // Later rules override earlier ones for the days they name, as in OSM.
  const forDay = (d: number) => {
    let spans: Span[] | null = null
    for (const r of rules) if (r.days.has(d)) spans = r.spans
    return spans
  }
  const t = forDay(today)
  if (t?.some(([s, e]) => minute >= s && minute < e)) return true
  // Still open from last night?
  const y = forDay(yesterday)
  if (y?.some(([, e]) => e > 24 * 60 && minute < e - 24 * 60)) return true
  // Only say "closed" when today is actually described.
  return t === null && !y?.some(([, e]) => e > 24 * 60) ? null : false
}
