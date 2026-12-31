import type { GameSummary, Mistake } from './types.ts'
import type { Habit } from './habits.ts'
import type { Outcome, Progress } from './review.ts'
import { LOST_CAUSE, RESCUED } from './accept.ts'
import { BLUNDER } from './analyze.ts'

export interface Puzzle {
  /** The position without move counters, so the same mistake in two games is one puzzle. */
  key: string
  mistake: Mistake
  /** The game it comes from. Habits come from many, so they have `habit` instead. */
  game: GameSummary | null
  habit?: Habit
  /** How many of the player's games reached this position and went wrong. */
  times: number
}

export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

/** Every blunder that threw away a playable game, deciding moves first, then newest first. */
export function allPuzzles(games: GameSummary[]): Puzzle[] {
  return collect(games, (g, m) => {
    if (g.loss?.ply === m.ply) return true
    return m.before - m.after >= BLUNDER - 0.05 && m.before >= 25 && m.after <= 75
  }).sort((a, b) => Number(b.game!.loss?.ply === b.mistake.ply) - Number(a.game!.loss?.ply === a.mistake.ply) || b.game!.endTime - a.game!.endTime)
}

/**
 * `set` is a cause from the report ("hung", "rushed"...) or one position ("<game id>-<ply>").
 * A cause gives the deciding move of every loss with that label.
 */
export function puzzlesFor(games: GameSummary[], set: string | null): Puzzle[] {
  if (!set) return allPuzzles(games)
  const one = /^(.+)-(\d+)$/.exec(set)
  if (one) return collect(games.filter((g) => g.id === one[1]), (_, m) => m.ply === Number(one[2]))
  return collect(games, (g, m) => g.loss?.ply === m.ply && (g.loss.what === set || g.loss.how === set))
}

/** The set that starts with this habit. */
export const habitSet = (h: Habit) => `habit-${h.seen.at(-1)!.id}-${h.mistake.ply}`

/** `set` is "habits", or one habit's set to start with that one. */
export function habitPuzzles(habits: Habit[], set = 'habits'): Puzzle[] {
  const first = habits.filter((h) => habitSet(h) === set)
  return [...first, ...habits.filter((h) => !first.includes(h))].map((habit) => ({ key: habit.key, mistake: habit.mistake, game: null, habit, times: habit.times }))
}

/** The biggest throwaways first: the most win chance lost in one move, newest first when equal. */
export const costliest = (puzzles: Puzzle[]) =>
  [...puzzles].sort((a, b) => (b.mistake.before - b.mistake.after) - (a.mistake.before - a.mistake.after) || (b.game?.endTime ?? 0) - (a.game?.endTime ?? 0))

export const SET_SIZE = 5

/** Positions without a clear answer don't count anywhere. */
export const playable = (puzzles: Puzzle[], progress: Map<string, Progress>) => puzzles.filter((p) => !progress.get(p.key)?.unclear)
export const unsolved = (puzzles: Puzzle[], progress: Map<string, Progress>) => playable(puzzles, progress).filter((p) => !progress.get(p.key)?.solved)

export const lostCause = (p: Puzzle) => p.mistake.before < LOST_CAUSE
const winnable = (p: Puzzle) => p.mistake.before >= RESCUED

/** Positions worth saving first. Keeps the order otherwise. */
const winnableFirst = (puzzles: Puzzle[]) => [...puzzles.filter(winnable), ...puzzles.filter((p) => !winnable(p) && !lostCause(p)), ...puzzles.filter(lostCause)]

/** Cuts a list down to one set: no position twice, at most one lost cause, and a winnable position to open with. */
function makeSet(puzzles: Puzzle[]): Puzzle[] {
  const set: Puzzle[] = []
  for (const p of puzzles) {
    if (set.length === SET_SIZE) break
    if (set.some((q) => q.key === p.key) || (lostCause(p) && set.some(lostCause))) continue
    set.push(p)
  }
  const opener = set.findIndex(winnable)
  return opener > 0 ? [set[opener], ...set.filter((_, i) => i !== opener)] : set
}

const due = (progress: Map<string, Progress>) => (a: Puzzle, b: Puzzle) => (progress.get(a.key)?.due ?? 0) - (progress.get(b.key)?.due ?? 0)

/**
 * The next few positions of something to finish, such as a boss or the habits.
 * Only brings up what's still unsolved: new positions first, then earlier misses.
 */
export function pickSet(puzzles: Puzzle[], progress: Map<string, Progress>): Puzzle[] {
  const left = unsolved(puzzles, progress)
  return makeSet([...winnableFirst(left.filter((p) => !progress.has(p.key))), ...winnableFirst(left.filter((p) => progress.has(p.key)).sort(due(progress)))])
}

/** Two habits, two recent blunders and one you missed before. Gaps are filled with other misses, then with other new positions. Nothing solved comes back. */
export function todaysFive(habits: Puzzle[], blunders: Puzzle[], progress: Map<string, Progress>, now: number): Puzzle[] {
  const missed = (list: Puzzle[]) => unsolved(list, progress).filter((p) => progress.has(p.key) && progress.get(p.key)!.due <= now).sort(due(progress))
  const fresh = (list: Puzzle[]) => playable(list, progress).filter((p) => !progress.has(p.key))
  const recent = winnableFirst([...fresh(blunders)].sort((a, b) => (b.game?.endTime ?? 0) - (a.game?.endTime ?? 0)))
  const mine = [...fresh(habits), ...missed(habits)].slice(0, 2)
  const before = missed([...habits, ...blunders]).filter((p) => !mine.includes(p))
  return makeSet([...mine, ...recent.slice(0, 2), ...before, ...recent, ...fresh(habits)])
}

/** One day's five, saved as they were dealt, so the set can be left halfway and stays the same all day. */
export interface Daily {
  /** As `2026-12-30`. */
  day: string
  puzzles: Puzzle[]
  /** One for each position. Null while it's still to do. */
  outcomes: (Outcome | null)[]
}

export const dailyDone = (d: Daily) => d.outcomes.every((o) => o !== null)

/** Picks up a saved set. Positions solved somewhere else in the meantime don't have to be done twice. */
export const resume = (d: Daily, progress: Map<string, Progress>): Daily =>
  ({ ...d, outcomes: d.puzzles.map((p, i) => d.outcomes[i] ?? (progress.get(p.key)?.solved ? 'helped' : null)) })

function collect(games: GameSummary[], keep: (g: GameSummary, m: Mistake) => boolean): Puzzle[] {
  const found = new Map<string, Puzzle>()
  for (const game of games) {
    for (const mistake of game.errors) {
      if (!keep(game, mistake)) continue
      const key = positionKey(mistake.fen)
      const seen = found.get(key)
      if (seen) seen.times++
      else found.set(key, { key, mistake, game, times: 1 })
    }
  }
  return [...found.values()]
}
