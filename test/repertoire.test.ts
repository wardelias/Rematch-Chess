import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { CoachData } from '../src/core/habits.ts'
import type { PastGame } from '../src/core/history.ts'
import * as R from '../src/core/repertoire.ts'
import { openingTrouble } from '../src/core/trouble.ts'
import type { GameSummary, Phase, Result } from '../src/core/types.ts'
import { mistake } from './make.ts'

const DAY = 86_400
const game = (opening: string, result: Result, over: Partial<PastGame> = {}): PastGame =>
  ({ id: '', url: '', side: 'w', result, timeClass: 'rapid', endTime: 0, opening, moves: 30, line: [], ...over })
const games = (opening: string, win: number, draw: number, loss: number, over: Partial<PastGame> = {}) =>
  [...Array(win).fill('win'), ...Array(draw).fill('draw'), ...Array(loss).fill('loss')].map((r: Result) => game(opening, r, over))
const CARO = 'Caro-Kann Defense'

describe('opening results', () => {
  it('counts each color on its own, most played first, and skips games without an opening', () => {
    const rows = R.openingStats([...games('Italian Game', 6, 2, 2), ...games(CARO, 3, 0, 9), ...games(CARO, 8, 0, 4, { side: 'b' }), ...games('Unknown opening', 5, 0, 0)])
    expect(rows).toMatchObject([
      { name: CARO, side: 'w', games: 12, win: 3, loss: 9, score: 25, verdict: 'fix' },
      { name: 'Italian Game', side: 'w', games: 10, win: 6, draw: 2, loss: 2, score: 70, verdict: 'keep' },
      { name: CARO, side: 'b', games: 12, verdict: 'keep' },
    ])
  })
  it('gives no verdict below ten games', () => {
    expect(R.openingStats(games(CARO, 0, 0, 9))[0].verdict).toBe('early')
    expect(R.openingStats(games(CARO, 5, 0, 5))[0].verdict).toBe('even')
  })
  it('names the opening that costs the most points, never one with few games', () => {
    const rows = R.openingStats([...games('Few', 0, 0, 9), ...games('Bad but rare', 2, 0, 8), ...games('Often', 40, 0, 60), ...games('Good', 60, 0, 40)])
    expect(R.costliestOpening(rows)?.name).toBe('Often')
    expect(R.costliestOpening(R.openingStats([...games('Few', 0, 0, 9), ...games('Level', 49, 0, 51)]))).toBeNull()
  })
  it('splits an opening into branches that add up to all its games', () => {
    const all = [...games(`${CARO}: Exchange Variation`, 5, 0, 5), ...games(`${CARO}: Advance Short Variation`, 6, 0, 6), ...games(CARO, 20, 0, 0)]
    const [row] = R.openingStats(all)
    const branches = R.openingBranches(all, row)
    expect(branches.map((b) => [b.name, b.games])).toEqual([[`${CARO}: Advance`, 12], [`${CARO}: Exchange`, 10], [R.OTHER_LINES, 20]])
    expect(R.findOpening(all, R.openingSet(branches[1]))).toMatchObject({ name: `${CARO}: Exchange`, games: 10 })
    expect(R.findOpening(all, R.openingSet(row))).toMatchObject({ name: CARO, games: 42 })
    expect(R.findOpening(all, 'opening-w-nothing')).toBeNull()
  })
  it('compares the last three months with the three before, with ten games in each', () => {
    const now = games(CARO, 8, 0, 2, { endTime: 1000 * DAY })
    const row = R.openingStats(now)[0]
    expect(R.openingTrend([...now, ...games(CARO, 5, 0, 5, { endTime: 900 * DAY })], row)).toMatchObject({ now: { score: 80 }, before: { score: 50 } })
    expect(R.openingTrend([...now, ...games(CARO, 4, 0, 5, { endTime: 900 * DAY })], row)).toBeNull()
  })
  it('follows the usual moves only as far as half the games go', () => {
    const line = (s: string) => ({ line: s.split(' ') })
    const all = [...games(CARO, 3, 0, 0, line('e4 c6 d4 d5')), ...games(CARO, 2, 0, 0, line('e4 c6 Nf3 d5')), ...games(CARO, 1, 0, 0, line('e4 c6 Nc3'))]
    expect(R.openingLines(all)).toEqual({ [`w ${CARO}`]: 'e4 c6 d4 d5' })
  })
})

describe('what the engine saw', () => {
  const analysed = (n: number, you: number, opp: number, phase: Phase | null = null) => Array.from({ length: n }, () => ({
    side: 'b', opening: CARO, you_: { openingLoss: you }, opp_: { openingLoss: opp },
    loss: phase && { what: 'tactic', how: 'none', ply: 21, heldWin: false }, errors: phase ? [mistake({ ply: 21, phase })] : [],
  }) as unknown as GameSummary)
  const row = { name: CARO, side: 'b' as const }
  it('tells a bad start from a good one lost later', () => {
    expect(R.openingPicture(row, analysed(10, 20, 8)).standing).toBe('behind')
    expect(R.openingPicture(row, analysed(10, 8, 20)).standing).toBe('ahead')
    expect(R.openingPicture(row, analysed(10, 10, 12)).standing).toBe('even')
    expect(R.openingPicture(row, analysed(9, 20, 8)).standing).toBeNull()
  })
  it('counts losses by the phase of the deciding move', () => {
    expect(R.openingPicture(row, [...analysed(3, 9, 9, 'middlegame'), ...analysed(2, 9, 9, 'endgame'), ...analysed(4, 9, 9)])).toMatchObject({ games: 9, losses: 5, decided: { opening: 0, middlegame: 3, endgame: 2 } })
  })
})

describe('the sample player\'s openings', () => {
  const coach = JSON.parse(readFileSync('public/sample/coach.json', 'utf8')) as CoachData
  const { games: analysed } = JSON.parse(readFileSync('public/sample/games.json', 'utf8')) as { games: GameSummary[] }
  const rows = R.openingStats(coach.history)
  it('covers every scanned game with a known opening', () => {
    expect(coach.history).toHaveLength(coach.scanned.games)
    expect(rows.reduce((n, r) => n + r.games, 0)).toBe(coach.history.filter((g) => g.opening !== 'Unknown opening').length)
    for (const r of rows) expect(r.win + r.draw + r.loss).toBe(r.games)
  })
  it('has a board of legal moves for every opening, and an address that finds it again', () => {
    for (const r of rows.flatMap((x) => [x, ...R.openingBranches(coach.history, x).filter((b) => b.name !== R.OTHER_LINES)])) {
      const c = new Chess()
      for (const san of coach.lines![R.lineKey(r)].split(' ')) expect(() => c.move(san)).not.toThrow()
      expect(R.findOpening(coach.history, R.openingSet(r))).toEqual(r)
    }
  })
  it('only trains the player\'s own moves from that opening', () => {
    for (const r of rows) for (const p of openingTrouble(r, coach.habits, analysed)) expect(p.mistake.side).toBe(r.side)
  })
})
