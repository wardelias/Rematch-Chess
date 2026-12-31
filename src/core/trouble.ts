import type { GameSummary, Side } from './types.ts'
import { MISTAKE } from './analyze.ts'
import type { Habit } from './habits.ts'
import { LINE_PLIES } from './history.ts'
import { inOpening, openingHabits } from './repertoire.ts'
import { positionKey, type Puzzle } from './training.ts'

const SHOWN = 5

/** The positions where an opening goes wrong: repeated mistakes first, then the costliest slips in the first 15 moves. */
export function openingTrouble(row: { name: string; side: Side }, habits: Habit[], games: GameSummary[]): Puzzle[] {
  const out: Puzzle[] = openingHabits(row, habits)
    .map((habit) => ({ key: habit.key, mistake: habit.mistake, game: null, habit, times: habit.times }))
  const slips = new Map<string, Puzzle>()
  for (const game of games) {
    if (game.side !== row.side || !inOpening(row.name, game.opening)) continue
    for (const mistake of game.errors) {
      const key = positionKey(mistake.fen)
      if (mistake.ply > LINE_PLIES || mistake.before - mistake.after < MISTAKE - 0.05 || out.some((p) => p.key === key)) continue
      const seen = slips.get(key)
      if (seen) seen.times++
      else slips.set(key, { key, mistake, game, times: 1 })
    }
  }
  const lost = (p: Puzzle) => p.times * (p.mistake.before - p.mistake.after)
  return [...out, ...[...slips.values()].sort((a, b) => lost(b) - lost(a))].slice(0, SHOWN)
}
