import type { RawGame, TimeClass } from '../core/types.ts'
import { isUsable } from '../core/games.ts'

const API = 'https://api.chess.com/pub/player'

export class ChessComError extends Error {}

/** A connection that dies silently would otherwise keep the page waiting forever. */
const ANSWER = 10_000
const DOWNLOAD = 45_000

/** Reads one address, giving up when the answer doesn't start or finish in time. */
async function read<T>(url: string, signal?: AbortSignal): Promise<{ status: number; ok: boolean; data: T | null }> {
  const own = new AbortController()
  const stop = () => own.abort(signal?.reason)
  signal?.throwIfAborted()
  signal?.addEventListener('abort', stop)
  let timer = setTimeout(() => own.abort(), ANSWER)
  try {
    const res = await fetch(url, { signal: own.signal })
    clearTimeout(timer)
    timer = setTimeout(() => own.abort(), DOWNLOAD)
    return { status: res.status, ok: res.ok, data: res.ok ? ((await res.json()) as T) : null }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: { status: number; ok: boolean; data: T | null }
    try {
      res = await read<T>(url, signal)
    } catch (e) {
      if (signal?.aborted) throw e
      // A refusal by chess.com's bot protection looks the same as being offline from here.
      if (attempt < 2) { await wait(1000 * 2 ** attempt, signal); continue }
      throw new ChessComError('Couldn\'t reach chess.com. Check your connection, turn off your VPN if you use one, and try again.')
    }
    if (res.ok) return res.data as T
    if (res.status === 404 || res.status === 410) throw new ChessComError('not-found')
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await wait(2000 * 2 ** attempt, signal); continue }
    throw new ChessComError(res.status === 429
      ? 'Chess.com is limiting requests right now. Wait a minute and try again.'
      : `Chess.com answered with an error (${res.status}). Try again in a minute.`)
  }
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(signal.reason) }, { once: true })
  })
}

/** Checks that a username exists and returns it with chess.com's own capitalisation. */
export async function findPlayer(name: string, signal?: AbortSignal): Promise<string> {
  const key = name.trim().toLowerCase()
  if (!/^[a-z0-9_-]{2,40}$/.test(key)) throw new ChessComError(`"${name.trim()}" isn't a valid chess.com username.`)
  try {
    const profile = await getJson<{ url: string; username: string }>(`${API}/${key}`, signal)
    return profile.url.split('/').pop() || profile.username
  } catch (e) {
    if (e instanceof ChessComError && e.message === 'not-found') {
      throw new ChessComError(`Chess.com has no player called "${name.trim()}". Check the spelling.`)
    }
    throw e
  }
}

/** Months that both the analysis and the yearly history read, so they are kept for the length of a run. */
const SHARED_MONTHS = 13

/** `.../games/2026/12` ends when January starts. */
function monthEnd(url: string): number {
  const [year, month] = url.split('/').slice(-2).map(Number)
  return Date.UTC(year, month) / 1000
}

/** One run's view of a player's games. Requests go one at a time, as chess.com asks of its visitors. */
export class Archive {
  private key: string
  private signal: AbortSignal
  private queue: Promise<unknown> = Promise.resolve()
  private months: Promise<string[]> | null = null
  private kept = new Map<string, Promise<RawGame[]>>()

  constructor(key: string, signal: AbortSignal) {
    this.key = key
    this.signal = signal
  }

  private get<T>(url: string): Promise<T> {
    const next = this.queue.then(() => getJson<T>(url, this.signal))
    this.queue = next.catch(() => {})
    return next
  }

  /** Newest first. */
  private list() {
    return (this.months ??= this.get<{ archives: string[] }>(`${API}/${this.key}/games/archives`).then((a) => a.archives.reverse()))
  }

  private month(url: string, index: number): Promise<RawGame[]> {
    const load = () => this.get<{ games: RawGame[] }>(url).then((m) => m.games.sort((a, b) => b.end_time - a.end_time))
    if (index >= SHARED_MONTHS) return load()
    const kept = this.kept.get(url) ?? load()
    this.kept.set(url, kept)
    return kept
  }

  /** Rated games in one time control that ended after `from`, fetching a month at a time. */
  async *newestFirst(timeClass: TimeClass, from: number): AsyncGenerator<RawGame> {
    for (const [i, url] of (await this.list()).entries()) {
      if (monthEnd(url) < from) return
      for (const g of await this.month(url, i)) if (g.end_time > from && g.time_class === timeClass && isUsable(g)) yield g
    }
  }

  /** Every rated game in these time controls that ended after `from`. */
  async since(from: number, classes: TimeClass[]): Promise<RawGame[]> {
    const out: RawGame[] = []
    for (const [i, url] of (await this.list()).entries()) {
      if (monthEnd(url) < from) break
      for (const g of await this.month(url, i)) if (g.end_time > from && classes.includes(g.time_class as TimeClass) && isUsable(g)) out.push(g)
    }
    return out
  }
}
