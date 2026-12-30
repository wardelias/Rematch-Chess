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
