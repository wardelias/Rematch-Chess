import type { RawGame, Result, Side, TimeClass } from './types.ts'
import { mean } from './score.ts'
import { EARLY_SIGN } from './report.ts'
import { toMeta } from './games.ts'
import { openingBranch, openingFamily } from './openings.ts'

/** A finished game without any engine work: enough for opening scores, streaks and repeated moves. */
export interface PastGame {
  id: string
  url: string
  side: Side
  result: Result
  timeClass: TimeClass
  endTime: number
  opening: string
  /** Full moves played. */
  moves: number
  /** The first moves of the game (SAN), for finding repeated positions. */
  line: string[]
}

/** Scores and patterns don't need the moves. */
export type Past = Omit<PastGame, 'line' | 'url'>

/** How deep into a game to look for repeated positions, in plies: 15 moves each. */
export const LINE_PLIES = 30
export const DAY = 86_400
export const HISTORY_DAYS = 365
export const OPENING_DAYS = 183

/** Reads the moves with a plain text scan: a full PGN parse of a year of games would freeze the page. */
export function toPast(g: RawGame, username: string): PastGame {
  const text = g.pgn!.slice(g.pgn!.lastIndexOf(']\n') + 2).replace(/\{[^}]*\}/g, ' ')
  const sans = text.split(/\s+/).filter((t) => /^[a-hKQRBNO]/.test(t))
  const { id, url, side, result, timeClass, endTime, opening } = toMeta(g, username)
  return { id, url, side, result, timeClass, endTime, opening, moves: Math.ceil(sans.length / 2), line: sans.slice(0, LINE_PLIES) }
}

const points = (g: { result: Result }) => (g.result === 'win' ? 100 : g.result === 'draw' ? 50 : 0)
export const score = (games: { result: Result }[]) => Math.round(mean(games.map(points)))
const since = <T extends Past>(games: T[], days: number) => {
  const from = Math.max(...games.map((g) => g.endTime)) - days * DAY
  return games.filter((g) => g.endTime >= from)
}

export interface OpeningScore {
  name: string
  side: Side
  games: number
  score: number
  verdict: 'keep' | 'fair' | 'fix'
}

const ROWS_PER_COLOR = 4

/**
 * Score per opening and color over the last six months. A branch gets its own row when it goes clearly better or worse
 * than the whole opening. Rows with fewer than ten games are left out: they'd be guesses.
 */
export function openingScores(all: Past[], timeClass: TimeClass): OpeningScore[] {
  const same = all.filter((g) => g.timeClass === timeClass)
  if (!same.length) return []
  const games = since(same, OPENING_DAYS)
  const out: OpeningScore[] = []
  for (const side of ['w', 'b'] as const) {
    const rows: OpeningScore[] = []
    const add = (name: string, side: Side, of: Past[]) => {
      const s = score(of)
      rows.push({ name, side, games: of.length, score: s, verdict: s >= 60 ? 'keep' : s < 50 ? 'fix' : 'fair' })
    }
    for (const [family, list] of groupBy(games.filter((g) => g.side === side && g.opening !== 'Unknown opening'), (g) => openingFamily(g.opening))) {
      if (list.length < EARLY_SIGN) continue
      add(family, side, list)
      for (const [branch, part] of groupBy(list, (g) => openingBranch(g.opening) ?? '')) {
        if (branch && part.length >= EARLY_SIGN && part.length < list.length * 0.8 && Math.abs(score(part) - score(list)) >= 8) add(`${family}: ${branch}`, side, part)
      }
    }
    out.push(...rows.sort((a, b) => b.games - a.games).slice(0, ROWS_PER_COLOR).sort((a, b) => b.score - a.score))
  }
  return out
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const x of items) out.set(key(x), [...(out.get(key(x)) ?? []), x])
  return out
}

/** One place where points go: a number, what it means, and how much is behind it. */
export interface Leak {
  key: 'long' | 'tilt' | 'color'
  value: number
  /** The score it's compared with. */
  against: number
  games: number
  /** Games behind `against`. */
  rest: number
  early: boolean
  /** `color` only: the weaker side. */
  side?: Side
}

/** A gap between two scores swings a lot, so it needs more games than a plain count before it stops being an early sign. */
export const EARLY_GAP = 30
const MIN_GAP = 8
/** Games started within this long of the last one belong to the same session. */
const SESSION = 45 * 60
const LONG = 60

/** Looks at the whole year: these gaps are noisy, and more games steady them. */
export function findLeaks(all: Past[], timeClass: TimeClass): Leak[] {
  const games = all.filter((g) => g.timeClass === timeClass).sort((a, b) => a.endTime - b.endTime)
  const out: Leak[] = []
  const add = (key: Leak['key'], weak: Past[], rest: Past[], side?: Side) => {
    const value = score(weak)
    const against = score(rest)
    if (weak.length < EARLY_SIGN || rest.length < EARLY_SIGN || against - value < MIN_GAP) return
    out.push({ key, value, against, games: weak.length, rest: rest.length, early: Math.min(weak.length, rest.length) < EARLY_GAP, side })
  }
  add('long', games.filter((g) => g.moves >= LONG), games.filter((g) => g.moves >= 10 && g.moves < 40))
  const after = (result: Result) => games.filter((g, i) => i > 0 && games[i - 1].result === result && g.endTime - games[i - 1].endTime <= SESSION)
  add('tilt', after('loss'), after('win'))
  const [white, black] = [games.filter((g) => g.side === 'w'), games.filter((g) => g.side === 'b')]
  if (score(white) < score(black)) add('color', white, black, 'w')
  else add('color', black, white, 'b')
  return out
}
