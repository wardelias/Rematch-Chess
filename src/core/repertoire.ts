import { isCurrent, type Habit } from './habits.ts'
import { DAY, groupBy, score, type Past, type PastGame } from './history.ts'
import { openingBranch, openingFamily } from './openings.ts'
import { EARLY_SIGN } from './report.ts'
import type { GameSummary, Phase, Side } from './types.ts'

/** How one opening, or one branch of it, goes for the player. Counts are games. */
export interface OpeningStats {
  name: string
  side: Side
  games: number
  win: number
  draw: number
  loss: number
  /** Percent of points taken: a draw is half a win. */
  score: number
  /** `early` below ten games: that few can't tell. */
  verdict: 'keep' | 'even' | 'fix' | 'early'
}

const UNKNOWN = 'Unknown opening'
/** Games in lines that chess.com gives no variation name. */
export const OTHER_LINES = 'Other lines'
const KEEP = 55
const FIX = 47

const count = (name: string, side: Side, of: Past[]): OpeningStats => {
  const n = (result: Past['result']) => of.filter((g) => g.result === result).length
  const s = score(of)
  return {
    name, side, games: of.length, win: n('win'), draw: n('draw'), loss: n('loss'), score: s,
    verdict: of.length < EARLY_SIGN ? 'early' : s >= KEEP ? 'keep' : s < FIX ? 'fix' : 'even',
  }
}
const byGames = (a: OpeningStats, b: OpeningStats) => b.games - a.games || a.name.localeCompare(b.name)

/** Every opening the player met, by color, most played first. */
export function openingStats(history: Past[]): OpeningStats[] {
  const known = history.filter((g) => g.opening !== UNKNOWN)
  return (['w', 'b'] as const).flatMap((side) =>
    [...groupBy(known.filter((g) => g.side === side), (g) => openingFamily(g.opening))].map(([name, of]) => count(name, side, of)).sort(byGames))
}

/** `Caro-Kann Defense: Exchange` covers every line of that branch, `Caro-Kann Defense` all of them. */
export function inOpening(row: string, opening: string): boolean {
  const branch = row.split(': ')[1]
  return openingFamily(row) === openingFamily(opening) && (!branch || openingBranch(opening) === branch)
}
export const gamesIn = <T extends { side: Side; opening: string }>(row: Pick<OpeningStats, 'name' | 'side'>, games: T[]) =>
  games.filter((g) => g.side === row.side && inOpening(row.name, g.opening))

/** The branches of an opening, most played first. Lines without a name of their own come last. */
export function openingBranches(history: Past[], row: OpeningStats): OpeningStats[] {
  if (row.name.includes(': ')) return []
  const parts = [...groupBy(gamesIn(row, history), (g) => openingBranch(g.opening) ?? '')]
  const named = parts.filter(([branch]) => branch).map(([branch, of]) => count(`${row.name}: ${branch}`, row.side, of)).sort(byGames)
  const rest = parts.find(([branch]) => !branch)?.[1]
  return named.length && rest ? [...named, count(OTHER_LINES, row.side, rest)] : named
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-')
export const openingSet = (o: Pick<OpeningStats, 'side' | 'name'>) => `opening-${o.side}-${slug(o.name)}`

/** The opening or branch behind the last part of an address. */
export function findOpening(history: Past[], set: string): OpeningStats | null {
  for (const row of openingStats(history)) {
    if (openingSet(row) === set) return row
    if (!set.startsWith(openingSet(row))) continue
    const branch = openingBranches(history, row).find((b) => b.name !== OTHER_LINES && openingSet(b) === set)
    if (branch) return branch
  }
  return null
}

/**
 * The opening that costs the most points: how far it scores below even, times how often it comes up.
 * Never one with fewer than ten games.
 */
export function costliestOpening(rows: OpeningStats[]): OpeningStats | null {
  const cost = (r: OpeningStats) => r.games * (50 - r.score)
  return rows.filter((r) => r.verdict === 'fix').sort((a, b) => cost(b) - cost(a))[0] ?? null
}

const TREND_DAYS = 91
/** The last three months against the three before. Null unless both have ten games. */
export function openingTrend(history: Past[], row: OpeningStats): { now: OpeningStats; before: OpeningStats } | null {
  const end = Math.max(...history.map((g) => g.endTime))
  const games = gamesIn(row, history)
  const between = (from: number, to: number) => count(row.name, row.side, games.filter((g) => g.endTime > end - from * DAY && g.endTime <= end - to * DAY))
  const [now, before] = [between(TREND_DAYS, 0), between(2 * TREND_DAYS, TREND_DAYS)]
  return now.games >= EARLY_SIGN && before.games >= EARLY_SIGN ? { now, before } : null
}

/** What the engine saw in the analysed games of an opening. */
export interface OpeningPicture {
  games: number
  /** How the player stands after the first ten moves. Null below ten games. */
  standing: 'ahead' | 'even' | 'behind' | null
  /** Losses by the phase of their deciding move. Losses without one aren't counted. */
  decided: Record<Phase, number>
  losses: number
}

export function openingPicture(row: Pick<OpeningStats, 'name' | 'side'>, analysed: GameSummary[]): OpeningPicture {
  const games = gamesIn(row, analysed)
  const decided = { opening: 0, middlegame: 0, endgame: 0 }
  for (const g of games) {
    const turn = g.loss?.ply != null ? g.errors.find((e) => e.ply === g.loss!.ply) : undefined
    if (turn) decided[turn.phase]++
  }
  // What both sides gave away comes within about four points of the engine's score at move ten, so this only names clear gaps.
  const gap = games.reduce((n, g) => n + g.opp_.openingLoss - g.you_.openingLoss, 0) / (games.length || 1)
  return {
    games: games.length,
    standing: games.length < EARLY_SIGN ? null : gap >= 5 ? 'ahead' : gap <= -5 ? 'behind' : 'even',
    decided,
    losses: decided.opening + decided.middlegame + decided.endgame,
  }
}

/** Repeated mistakes the player still makes in an opening. */
export const openingHabits = (row: Pick<OpeningStats, 'name' | 'side'>, habits: Habit[]) =>
  habits.filter((h) => isCurrent(h) && h.mistake.side === row.side && inOpening(row.name, h.opening))

const LINE_MOST = 10
export const lineKey = (o: Pick<OpeningStats, 'side' | 'name'>) => `${o.side} ${o.name}`

/** The usual first moves of each opening and branch: one each, then as far as at least half of its games go the same way. */
export function openingLines(games: PastGame[]): Record<string, string> {
  const out: Record<string, string> = {}
  const usual = (of: PastGame[]) => {
    const line: string[] = []
    let same = of
    while (line.length < LINE_MOST) {
      const next = [...groupBy(same.filter((g) => g.line[line.length]), (g) => g.line[line.length])].sort((a, b) => b[1].length - a[1].length)[0]
      if (!next || (line.length >= 2 && next[1].length * 2 < of.length)) break
      line.push(next[0])
      same = next[1]
    }
    return line.join(' ')
  }
  const known = games.filter((g) => g.opening !== UNKNOWN)
  for (const name of [(g: PastGame) => openingFamily(g.opening), (g: PastGame) => { const b = openingBranch(g.opening); return b && `${openingFamily(g.opening)}: ${b}` }]) {
    for (const [key, of] of groupBy(known.filter((g) => name(g)), (g) => lineKey({ side: g.side, name: name(g)! }))) out[key] = usual(of)
  }
  return out
}
