import type { Puzzle } from '../src/core/training.ts'
import type { Progress } from '../src/core/review.ts'
import type { Mistake } from '../src/core/types.ts'

export const mistake = (over: Partial<Mistake> = {}): Mistake => ({
  ply: 21, side: 'w', san: 'Nf3', uci: 'g1f3', bestSan: 'e4', bestUci: 'e2e4', before: 60, after: 20, kind: 'hung', phase: 'middlegame',
  spent: 2, clock: 500, fen: 'x w - - 0 11', punish: [], better: [], note: '', ...over,
})
/** A position whose win chance before the mistake was `before`, from a game that ended at `endTime`. */
export const puzzle = (key: string, before = 60, endTime = 0): Puzzle =>
  ({ key, mistake: mistake({ before }), game: { id: key, endTime } as Puzzle['game'], times: 1 })
export const waiting = (due: number, over: Partial<Progress> = {}): Progress => ({ step: 1, due, solved: false, ...over })
export const keys = (set: Puzzle[]) => set.map((p) => p.key)
