import type { GameSummary, What } from './types.ts'
import type { Progress } from './review.ts'
import { lostCause, playable, puzzlesFor, unsolved, type Puzzle } from './training.ts'

export const BOSS_MIN = 5
export const BOSS_MAX = 10
export type BossKey = Exclude<What, 'none'>
const KEYS: BossKey[] = ['hung', 'tactic', 'endgame', 'opening', 'outplayed']

/** The positions each boss was given when it was first fought, so new games don't change a fight halfway. */
export type Roster = [BossKey, string[]][]

export interface Boss {
  key: BossKey
  positions: Puzzle[]
  /** Positions still to solve: the boss's health. */
  left: number
  state: 'open' | 'beaten' | 'locked'
}

/** One boss per kind of loss, the most common first. Only one can be fought at a time: beating it unlocks the next. */
export function buildBosses(games: GameSummary[], progress: Map<string, Progress>, roster: Roster): Boss[] {
  const saved = new Map(roster)
  const all = KEYS.map((key) => ({ key, puzzles: playable(puzzlesFor(games, key), progress) }))
  const pick = (puzzles: Puzzle[]) => {
    const rank = (p: Puzzle) => (lostCause(p) ? 2 : 0) + (progress.get(p.key)?.solved ? 1 : 0)
    return [...puzzles].sort((a, b) => rank(a) - rank(b)).slice(0, BOSS_MAX)
  }
  const bosses = all
    .map(({ key, puzzles }) => ({ key, size: puzzles.length, positions: saved.has(key) ? puzzles.filter((p) => saved.get(key)!.includes(p.key)) : pick(puzzles) }))
    .filter((b) => (saved.has(b.key) ? b.positions.length : b.size >= BOSS_MIN))
    .sort((a, b) => place(roster, a.key) - place(roster, b.key) || b.size - a.size)
  let open = false
  return bosses.map(({ key, positions }) => {
    const left = unsolved(positions, progress).length
    const state = !left ? 'beaten' : open ? 'locked' : 'open'
    if (left) open = true
    return { key, positions, left, state }
  })
}

const place = (roster: Roster, key: BossKey) => {
  const i = roster.findIndex(([k]) => k === key)
  return i < 0 ? roster.length : i
}
