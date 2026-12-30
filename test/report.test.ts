import { describe, expect, it } from 'vitest'
import { buildReport, EARLY_SIGN } from '../src/core/report.ts'
import { allPuzzles, pickSet, puzzlesFor, unsolved, type Progress } from '../src/core/training.ts'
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
    expect(r.verdict).toMatchObject({ title: 'You lose because you play too fast', firm: true })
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

describe('training sets', () => {
  const NOW = 1000
  const games = many(8, 'hung', 'rushed')
  const hung = puzzlesFor(games, 'hung')
  const rushed = puzzlesFor(games, 'rushed')
  const progress = (entries: [number, Progress][]) => new Map(entries.map(([i, p]) => [hung[i].key, p]))

  it('deals five at a time', () => {
    expect(pickSet(hung, new Map(), true, NOW)).toEqual(hung.slice(0, 5))
  })
  it('counts a position solved in one set as solved in every set', () => {
    const p = progress([[0, { due: 5000, solved: true }]])
    expect(unsolved(hung, p)).toHaveLength(7)
    expect(unsolved(rushed, p)).toHaveLength(7)
    expect(pickSet(rushed, p, true, NOW).map((x) => x.key)).not.toContain(hung[0].key)
  })
  it('brings a missed position back after the new ones', () => {
    const p = progress([[0, { due: 500, solved: false }], [1, { due: 5000, solved: true }]])
    const keys = [...pickSet(hung, p, true, NOW), ...pickSet(hung.slice(0, 4), p, true, NOW)].map((x) => x.key)
    expect(keys.slice(0, 5)).toEqual(hung.slice(2, 7).map((x) => x.key))
    expect(keys.slice(5)).toEqual([2, 3, 0].map((i) => hung[i].key))
  })
  it('starts mixed practice with reviews that are due, solved or not', () => {
    const p = progress([[3, { due: 900, solved: true }], [4, { due: 5000, solved: true }]])
    const keys = pickSet(hung, p, false, NOW).map((x) => x.key)
    expect(keys[0]).toBe(hung[3].key)
    expect(keys).not.toContain(hung[4].key)
  })
  it('has nothing left once everything is solved', () => {
    expect(pickSet(hung, new Map(hung.map((x) => [x.key, { due: 5000, solved: true }])), true, NOW)).toEqual([])
  })
})
