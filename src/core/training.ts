import type { GameSummary, Mistake } from './types.ts'
import { BLUNDER } from './analyze.ts'

export interface Puzzle {
  /** The position without move counters, so the same mistake in two games is one puzzle. */
  key: string
  mistake: Mistake
  game: GameSummary
  /** How many of the player's games reached this position and went wrong. */
  times: number
}

export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

/** Every blunder that threw away a playable game, deciding moves first, then newest first. */
export function allPuzzles(games: GameSummary[]): Puzzle[] {
  return collect(games, (g, m) => {
    if (g.loss?.ply === m.ply) return true
    return m.before - m.after >= BLUNDER - 0.05 && m.before >= 25 && m.after <= 75
  }).sort((a, b) => Number(b.game.loss?.ply === b.mistake.ply) - Number(a.game.loss?.ply === a.mistake.ply) || b.game.endTime - a.game.endTime)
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

export const SET_SIZE = 5

/** What this device remembers about a position. Keyed by position, so it counts in every set that contains it. */
export interface Progress {
  due: number
  /** Found the move at least once without being shown it. */
  solved: boolean
}

export const unsolved = (puzzles: Puzzle[], progress: Map<string, Progress>) => puzzles.filter((p) => !progress.get(p.key)?.solved)

/**
 * The next few positions to play.
 * A cause is something to finish, so it only brings up what's still unsolved: new positions first, then earlier misses.
 * Without a cause, positions that are due for review come first.
 */
export function pickSet(puzzles: Puzzle[], progress: Map<string, Progress>, cause: boolean, now: number): Puzzle[] {
  const due = (p: Puzzle) => progress.get(p.key)?.due ?? 0
  const fresh = puzzles.filter((p) => !progress.has(p.key))
  const missed = unsolved(puzzles, progress).filter((p) => progress.has(p.key)).sort((a, b) => due(a) - due(b))
  if (cause) return [...fresh, ...missed].slice(0, SET_SIZE)
  const review = puzzles.filter((p) => progress.has(p.key) && due(p) <= now).sort((a, b) => due(a) - due(b))
  return [...new Set([...review, ...fresh, ...missed])].slice(0, SET_SIZE)
}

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
