import { fixOpening } from './openings.ts'
import type { GameMeta, RawGame, Result, TimeClass } from './types.ts'

const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'])

export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Standard, rated games with moves. Variants such as Chess960 need different analysis. */
export function isUsable(g: RawGame): boolean {
  return g.rules === 'chess' && g.rated && Boolean(g.pgn) && / 1\. /.test(` ${g.pgn!.split('\n\n')[1] ?? ''}`)
}

export function parseTimeControl(tc: string): { base: number; inc: number } {
  if (tc.includes('/')) return { base: 0, inc: 0 }
  const [base, inc] = tc.split('+').map(Number)
  return { base: base || 0, inc: inc || 0 }
}

/** `.../openings/Italian-Game-Two-Knights-Defense-4.Ng5-d5` -> `Italian Game: Two Knights Defense` */
export function openingName(eco?: string): string {
  const slug = eco?.split('/openings/')[1]
  if (!slug) return 'Unknown opening'
  return fixOpening(slug.replace(/(-with)?-?\d.*$/, '').replace(/-/g, ' ')) || 'Unknown opening'
}

export function toMeta(g: RawGame, username: string): GameMeta {
  const white = sameName(g.white.username, username)
  const me = white ? g.white : g.black
  const them = white ? g.black : g.white
  const result: Result = me.result === 'win' ? 'win' : DRAWS.has(me.result) ? 'draw' : 'loss'
  return {
    id: g.uuid,
    url: g.url,
    side: white ? 'w' : 'b',
    you: me.rating,
    opponent: { name: them.username, rating: them.rating },
    result,
    ending: result === 'win' ? them.result : me.result,
    timeClass: g.time_class as TimeClass,
    ...parseTimeControl(g.time_control),
    endTime: g.end_time,
    opening: openingName(g.eco),
  }
}
