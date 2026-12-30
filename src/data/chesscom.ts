import type { RawGame, TimeClass } from '../core/types.ts'
import { isUsable } from '../core/games.ts'

const API = 'https://api.chess.com/pub/player'

export class ChessComError extends Error {}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await fetch(url, { signal })
    } catch (e) {
      if (signal?.aborted) throw e
      // A refusal by chess.com's bot protection looks the same as being offline from here.
      if (attempt < 2) { await wait(1000 * 2 ** attempt, signal); continue }
      throw new ChessComError('Couldn\'t reach chess.com. Check your connection, turn off your VPN if you use one, and try again.')
    }
    if (res.ok) return res.json() as Promise<T>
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

/** Yields a player's rated games in one time control, newest first, fetching one month at a time. */
export async function* gamesNewestFirst(key: string, timeClass: TimeClass, signal?: AbortSignal): AsyncGenerator<RawGame> {
  const { archives } = await getJson<{ archives: string[] }>(`${API}/${key}/games/archives`, signal)
  for (const url of archives.reverse()) {
    const { games } = await getJson<{ games: RawGame[] }>(url, signal)
    for (const g of games.sort((a, b) => b.end_time - a.end_time)) {
      if (g.time_class === timeClass && isUsable(g)) yield g
    }
  }
}
