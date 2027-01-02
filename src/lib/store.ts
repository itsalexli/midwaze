import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export interface Participant {
  id: string
  name: string
  label: string // the address as chosen from autocomplete
  lat: number
  lng: number
  created_at: string
}

/** Enough about a place to show it on the shortlist, even once it's out of the current search. */
export interface PickedPlace {
  name: string
  lat: number
  lng: number
  /** restaurant, cafe, fun, or custom for a place someone searched for. */
  category: string
  kind?: string
  address?: string
}

export interface Vote {
  participant_id: string
  place_id: string
  place: PickedPlace
  created_at: string
}

export interface Session {
  id: string
  title: string | null
  /** 4-digit room code; null for meetups made before codes existed. */
  code?: string | null
  participants: Participant[]
  /** Missing when the database hasn't had supabase/migrations/004 yet: voting is then hidden. */
  votes?: Vote[]
}

export interface CreatedSession {
  id: string
  code: string | null
}

export interface NewParticipant {
  name: string
  label: string
  lat: number
  lng: number
}

/** Everything the UI needs from storage. Supabase in production; the browser when no keys are set. */
export interface SessionStore {
  readonly mode: 'supabase' | 'local'
  createSession(title: string): Promise<CreatedSession>
  /** The session id for a room code, or null if no meetup has it. */
  resolveCode(code: string): Promise<string | null>
  getSession(id: string): Promise<Session | null>
  addParticipant(sessionId: string, p: NewParticipant): Promise<Participant>
  removeParticipant(sessionId: string, participantId: string): Promise<void>
  /** Votes for a place, or takes the vote back. Resolves to true when the person now has a vote on it. */
  toggleVote(sessionId: string, participantId: string, placeId: string, place: PickedPlace): Promise<boolean>
  /** Calls back whenever someone else changes the session. Returns an unsubscribe function. */
  subscribe(sessionId: string, onChange: () => void): () => void
}

export const MAX_PARTICIPANTS = 20
export const CODE_PATTERN = /^\d{4}$/

/** Turns database errors into sentences people can act on. */
function friendly(message: string): Error {
  if (/too many requests/i.test(message)) return new Error('Slow down a little. Try again in a few minutes.')
  return new Error(message)
}

// ---------------------------------------------------------------- Supabase

/**
 * The tables are locked down: the browser can only call the functions in
 * supabase/schema.sql, each of which needs the session id. So a session's
 * addresses are visible only to people who have its link.
 *
 * Live updates use a Realtime broadcast channel per session: whoever makes a
 * change pings the channel and everyone else re-reads the session.
 */
class SupabaseStore implements SessionStore {
  readonly mode = 'supabase' as const
  private client: SupabaseClient

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey, { auth: { persistSession: false } })
  }

  async createSession(title: string) {
    const { data, error } = await this.client.rpc('create_meetup', { p_title: title })
    if (!error) return data as CreatedSession
    // Database not migrated yet (supabase/migrations/002): fall back to the old function.
    if (error.code === 'PGRST202') {
      const old = await this.client.rpc('create_session', { p_title: title })
      if (old.error) throw friendly(old.error.message)
      return { id: old.data as string, code: null }
    }
    throw friendly(error.message)
  }

  async resolveCode(code: string) {
    const { data, error } = await this.client.rpc('resolve_code', { p_code: code })
    if (error) throw friendly(error.message)
    return (data as string | null) ?? null
  }

  async getSession(id: string) {
    const { data, error } = await this.client.rpc('get_session', { p_session: id })
    if (error) throw new Error(error.message)
    return (data as Session | null) ?? null
  }

  async addParticipant(sessionId: string, p: NewParticipant) {
    const { data, error } = await this.client.rpc('add_participant', {
      p_session: sessionId,
      p_name: p.name,
      p_label: p.label,
      p_lat: p.lat,
      p_lng: p.lng,
    })
    if (error) throw friendly(error.message)
    await this.ping(sessionId)
    return data as Participant
  }

  async removeParticipant(sessionId: string, participantId: string) {
    const { error } = await this.client.rpc('remove_participant', {
      p_session: sessionId,
      p_participant: participantId,
    })
    if (error) throw new Error(error.message)
    await this.ping(sessionId)
  }

  async toggleVote(sessionId: string, participantId: string, placeId: string, place: PickedPlace) {
    const { data, error } = await this.client.rpc('toggle_vote', {
      p_session: sessionId,
      p_participant: participantId,
      p_place_id: placeId,
      p_place: place,
    })
    if (error) throw friendly(error.message)
    await this.ping(sessionId)
    return data as boolean
  }

  /**
   * One channel per session for the life of the page. Listeners come and go;
   * the channel stays, which avoids tearing it down and re-joining the same
   * topic (React mounts effects twice in development).
   */
  private channels = new Map<string, { ch: ReturnType<SupabaseClient['channel']>; listeners: Set<() => void> }>()

  private channelFor(sessionId: string) {
    let entry = this.channels.get(sessionId)
    if (!entry) {
      const listeners = new Set<() => void>()
      const ch = this.client
        .channel(`midway:${sessionId}`, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'changed' }, () => listeners.forEach((fn) => fn()))
      ch.subscribe()
      entry = { ch, listeners }
      this.channels.set(sessionId, entry)
    }
    return entry
  }

  private async ping(sessionId: string) {
    const entry = this.channels.get(sessionId)
    if (entry) await entry.ch.send({ type: 'broadcast', event: 'changed', payload: {} })
  }

  subscribe(sessionId: string, onChange: () => void) {
    const { listeners } = this.channelFor(sessionId)
    listeners.add(onChange)
    // A safety net in case a broadcast is missed (phone asleep, flaky network).
    const poll = window.setInterval(onChange, 20_000)
    const onFocus = () => onChange()
    window.addEventListener('focus', onFocus)
    return () => {
      listeners.delete(onChange)
      window.clearInterval(poll)
      window.removeEventListener('focus', onFocus)
    }
  }
}

// ---------------------------------------------------------------- Local

/** Keeps sessions in this browser's storage. Other tabs on this device stay in sync. */
class LocalStore implements SessionStore {
  readonly mode = 'local' as const
  private key = (id: string) => `midway:session:${id}`

  private read(id: string): Session | null {
    const raw = localStorage.getItem(this.key(id))
    return raw ? (JSON.parse(raw) as Session) : null
  }

  private write(s: Session) {
    localStorage.setItem(this.key(s.id), JSON.stringify(s))
  }

  async createSession(title: string) {
    const id = crypto.randomUUID()
    let code = ''
    do code = String(Math.floor(Math.random() * 10_000)).padStart(4, '0')
    while (localStorage.getItem(`midway:code:${code}`))
    localStorage.setItem(`midway:code:${code}`, id)
    this.write({ id, title, code, participants: [] })
    return { id, code }
  }

  async resolveCode(code: string) {
    return localStorage.getItem(`midway:code:${code}`)
  }

  async getSession(id: string) {
    const s = this.read(id)
    return s ? { ...s, votes: s.votes ?? [] } : null
  }

  async addParticipant(sessionId: string, p: NewParticipant) {
    const s = this.read(sessionId)
    if (!s) throw new Error('This meetup no longer exists.')
    if (s.participants.length >= MAX_PARTICIPANTS) throw new Error(`A meetup can have up to ${MAX_PARTICIPANTS} people.`)
    const participant: Participant = { ...p, id: crypto.randomUUID(), created_at: new Date().toISOString() }
    s.participants.push(participant)
    this.write(s)
    return participant
  }

  async removeParticipant(sessionId: string, participantId: string) {
    const s = this.read(sessionId)
    if (!s) return
    s.participants = s.participants.filter((p) => p.id !== participantId)
    s.votes = (s.votes ?? []).filter((v) => v.participant_id !== participantId)
    this.write(s)
  }

  async toggleVote(sessionId: string, participantId: string, placeId: string, place: PickedPlace) {
    const s = this.read(sessionId)
    if (!s) throw new Error('This meetup no longer exists.')
    if (!s.participants.some((p) => p.id === participantId)) throw new Error('Add your address to this meetup to vote.')
    const votes = s.votes ?? []
    const mine = (v: Vote) => v.participant_id === participantId && v.place_id === placeId
    const had = votes.some(mine)
    if (!had && new Set(votes.map((v) => v.place_id)).size >= 30) throw new Error('The shortlist is full (30 places).')
    s.votes = had
      ? votes.filter((v) => !mine(v))
      : [...votes, { participant_id: participantId, place_id: placeId, place, created_at: new Date().toISOString() }]
    this.write(s)
    return !had
  }

  subscribe(sessionId: string, onChange: () => void) {
    const onStorage = (e: StorageEvent) => {
      if (e.key === this.key(sessionId)) onChange()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const store: SessionStore = url && anonKey ? new SupabaseStore(url, anonKey) : new LocalStore()

/** Remembers which entry in a session is "you", so the UI can label it. */
export const me = {
  get(sessionId: string): string | null {
    return localStorage.getItem(`midway:me:${sessionId}`)
  },
  set(sessionId: string, participantId: string) {
    localStorage.setItem(`midway:me:${sessionId}`, participantId)
  },
  clear(sessionId: string) {
    localStorage.removeItem(`midway:me:${sessionId}`)
  },
}
