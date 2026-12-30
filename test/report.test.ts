import { describe, expect, it } from 'vitest'
import { buildReport, EARLY_SIGN } from '../src/core/report.ts'
import { allPuzzles, puzzlesFor } from '../src/core/training.ts'
import type { GameSummary, How, Mistake, SideStats, What } from '../src/core/types.ts'

const side = (over: Partial<SideStats> = {}): SideStats => ({
  moves: 30, accuracy: 80, inaccuracies: 0, mistakes: 0, blunders: 1, hung: 0, tactics: 0, rushedBlunders: 0, timeTroubleBlunders: 0,
  fastMoves: 10, fastBlunders: 1, slowMoves: 10, slowBlunders: 0, openingLoss: 5, openingMoves: 10, endgameLoss: 0, endgameMoves: 0,
  heldWin: false, times: [2, 4], ...over,
})
const error = (n: number, over: Partial<Mistake> = {}): Mistake => ({
  ply: 21, side: 'w', san: 'Nf3', uci: 'g1f3', bestSan: 'e4', bestUci: 'e2e4', before: 60, after: 20, kind: 'hung', phase: 'middlegame',
  spent: 2, clock: 500, fen: `position${n} w - - 0 11`, punish: [], better: [], note: '', ...over,
})
let n = 0
const lost = (what: What, how: How, over: Partial<GameSummary> = {}): GameSummary => {
  n++
  return {
    id: `g${n}`, url: '', side: 'w', you: 1200, opponent: { name: 'x', rating: 1200 }, result: 'loss', ending: 'resigned', timeClass: 'rapid',
    base: 600, inc: 0, endTime: n, opening: '', version: 1, plies: 60, you_: side(), opp_: side({ times: [6, 8] }),
    loss: { what, how, ply: what === 'none' ? null : 21, heldWin: how === 'thrown' }, errors: [error(n)], ...over,
  }
}
const many = (count: number, what: What, how: How) => Array.from({ length: count }, () => lost(what, how))

describe('verdict', () => {
  it('leads with the most common cause once it has enough games', () => {
    const r = buildReport([...many(EARLY_SIGN + 2, 'hung', 'rushed'), ...many(3, 'tactic', 'rushed')])
    expect(r.verdict).toMatchObject({ title: 'Your costliest blunders are quick ones', firm: true })
    expect(r.verdict.detail).toMatch(/^15 of 15 losses/)
  })
  it('never makes an early sign the headline', () => {
    const r = buildReport(many(EARLY_SIGN - 1, 'hung', 'rushed'))
    expect(r.verdict.firm).toBe(false)
    expect(r.verdict.title).toBe('No clear verdict yet')
    expect(r.what[0].early).toBe(true)
  })
  it('passes over a bigger group that says little', () => {
    const r = buildReport([...many(14, 'outplayed', 'none'), ...many(11, 'hung', 'none')])
    expect(r.verdict.title).toBe('You lose because you hang pieces')
  })
  it('copes with no games and no losses', () => {
    expect(buildReport([]).verdict.firm).toBe(false)
    const win = lost('hung', 'none', { result: 'win', loss: null })
    expect(buildReport([win]).what).toEqual([])
  })
})

describe('report', () => {
  it('ranks the two lists separately and accounts for every loss', () => {
    const r = buildReport([...many(4, 'hung', 'thrown'), ...many(6, 'endgame', 'rushed'), lost('none', 'time')])
    expect(r.what.map((c) => [c.key, c.examples.length])).toEqual([['endgame', 6], ['hung', 4]])
    expect(r.how.map((c) => [c.key, c.examples.length])).toEqual([['rushed', 6], ['thrown', 4], ['time', 1]])
    expect(r.notLost).toHaveLength(1)
    expect(r.heldWinLosses).toBe(4)
  })
  it('compares time per move with opponents', () => {
    const r = buildReport(many(12, 'hung', 'none'))
    expect(r.compare.find((c) => c.key === 'avg-time')).toMatchObject({ you: 3, opp: 7, sample: '12 games', early: false })
  })
})

describe('training', () => {
  it('opens exactly the positions behind a cause', () => {
    const games = [...many(3, 'hung', 'rushed'), ...many(2, 'tactic', 'rushed'), ...many(1, 'hung', 'none')]
    expect(puzzlesFor(games, 'rushed')).toHaveLength(5)
    expect(puzzlesFor(games, 'hung')).toHaveLength(4)
    expect(puzzlesFor(games, `${games[0].id}-21`)).toHaveLength(1)
    expect(puzzlesFor(games, `${games[0].id}-22`)).toHaveLength(0)
  })
  it('merges the same position from two games', () => {
    const a = lost('hung', 'none', { errors: [error(1, { fen: 'same w KQ - 0 11' })] })
    const b = lost('hung', 'none', { errors: [error(1, { fen: 'same w KQ - 3 12' })] })
    expect(puzzlesFor([a, b], 'hung')).toMatchObject([{ times: 2 }])
  })
  it('leaves out blunders that changed nothing', () => {
    const still = lost('hung', 'none', { result: 'win', loss: null, errors: [error(9, { before: 100, after: 78 })] })
    expect(allPuzzles([still])).toHaveLength(0)
  })
})
