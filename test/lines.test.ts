import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { CoachData, Habit } from '../src/core/habits.ts'
import type { PastGame } from '../src/core/history.ts'
import { buildLine, keptTo, nextMoves, sharedMoves, startingWith, type LineMove } from '../src/core/lines.ts'
import { learnable, masteryKey, standing, stepsAt, winsWith } from '../src/core/mastery.ts'
import { gamesIn, openingStats } from '../src/core/repertoire.ts'
import { positionKey } from '../src/core/training.ts'
import type { Result, Side } from '../src/core/types.ts'
import { mistake } from './make.ts'

const PHILIDOR = 'Philidor Defense'
const game = (line: string, result: Result = 'win', over: Partial<PastGame> = {}): PastGame =>
  ({ id: line, url: '', side: 'w', result, timeClass: 'rapid', endTime: 0, opening: PHILIDOR, moves: 30, line: line.split(' '), ...over })
const times = (n: number, line: string, result: Result = 'win', over: Partial<PastGame> = {}) => Array.from({ length: n }, () => game(line, result, over))

/** An engine that likes one move per position, and charges `cost` centipawns for the ones named in `bad`. */
const engine = (best: Record<string, string>, bad: Record<string, number> = {}) => ({
  asked: 0,
  async evaluate(fen: string) {
    this.asked++
    const c = new Chess(fen)
    const key = positionKey(fen)
    return { score: bad[key] ?? 0, pv: [best[key] ?? c.moves({ verbose: true })[0].lan], depth: 15 }
  },
})
const at = (line: string) => { const c = new Chess(); for (const san of line.split(' ')) c.move(san); return positionKey(c.fen()) }

describe('the move tree', () => {
  const games = [...times(6, 'e4 e5 Nf3 d6 c3'), ...times(3, 'e4 e5 Nf3 d6 d4', 'loss'), game('e4 e5 Nf3 d6 Bc4', 'draw')]
  it('counts what was played next, most played first, with results', () => {
    expect(nextMoves(startingWith(games, ['e4', 'e5', 'Nf3', 'd6']), 4)).toEqual([
      { san: 'c3', games: 6, win: 6, draw: 0, loss: 0 }, { san: 'd4', games: 3, win: 0, draw: 0, loss: 3 }, { san: 'Bc4', games: 1, win: 0, draw: 1, loss: 0 }])
  })
  it('opens where the games part ways', () => expect(sharedMoves(games)).toEqual(['e4', 'e5', 'Nf3', 'd6']))
  it('stops at the end of a single game', () => {
    expect(sharedMoves([game('e4 e5')])).toEqual([])
    expect(nextMoves([game('e4 e5')], 2)).toEqual([])
  })
})

describe('a line to learn', () => {
  const games = times(12, 'e4 e5 Nf3 d6 c3 Nf6')
  it('takes the usual moves of both sides, then the engine\'s, for eight moves', async () => {
    const line = await buildLine(games, 'w', engine({}))
    expect(line.slice(0, 6).map((m) => [m.san, m.from, m.games])).toEqual([['e4', 'games', 12], ['e5', 'games', 12], ['Nf3', 'games', 12], ['d6', 'games', 12], ['c3', 'games', 12], ['Nf6', 'games', 12]])
    expect(line).toHaveLength(15)
    expect(line.slice(6).every((m) => m.from === 'engine' && m.games === 0)).toBe(true)
  })
  it('ends on a move by the player as Black too', async () => {
    expect(await buildLine(games, 'b', engine({}))).toHaveLength(16)
  })
  it('replaces a usual move that costs five points, and says so', async () => {
    const e = engine({ [at('e4 e5 Nf3 d6')]: 'd2d4' }, { [at('e4 e5 Nf3 d6 c3')]: -100 })
    expect((await buildLine(games, 'w', e))[4]).toMatchObject({ san: 'd4', from: 'engine', instead: { san: 'c3', cost: 9 } })
  })
  it('prefers another move the player knows over a new one', async () => {
    const e = engine({ [at('e4 e5 Nf3 d6')]: 'd2d4' }, { [at('e4 e5 Nf3 d6 c3')]: -100 })
    expect((await buildLine([...games, ...times(4, 'e4 e5 Nf3 d6 Bc4')], 'w', e))[4]).toMatchObject({ san: 'Bc4', from: 'games', games: 4, instead: { san: 'c3' } })
  })
  it('never teaches a repeated mistake, and uses its better move', async () => {
    const m = mistake({ uci: 'c2c3', bestUci: 'd2d4', before: 60, after: 52 })
    const habits = [{ id: `${at('e4 e5 Nf3 d6')}|c2c3`, mistake: m } as Habit]
    expect((await buildLine(games, 'w', engine({}), { habits }))[4]).toMatchObject({ san: 'd4', instead: { san: 'c3', cost: 8 } })
  })
  it('keeps a gambit: the first two moves choose the opening', async () => {
    const kings = times(12, 'e4 e5 f4 exf4')
    expect((await buildLine(kings, 'w', engine({}, { [at('e4 e5 f4')]: -80 })))[2]).toMatchObject({ san: 'f4', from: 'games' })
    expect((await buildLine(kings, 'w', engine({}, { [at('e4 e5 f4')]: -300 })))[2].san).not.toBe('f4')
  })
  it('stops when asked to', async () => {
    await expect(buildLine(games, 'w', engine({}), { signal: AbortSignal.abort() })).rejects.toThrow()
  })
  it('knows who left the line first', () => {
    const line = 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3'.split(' ').map((san) => ({ san }))
    const kept = (moves: string, side: Side = 'w') => keptTo(line, side, moves.split(' '))
    expect(kept('e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3 Be7')).toBe(true)
    expect(kept('e4 e5 Nf3 d6 d4 exd4 Nxd4 g6 Bc4')).toBe(true)
    expect(kept('e4 e5 Nf3 d6 d4 exd4 Nxd4')).toBe(true)
    expect(kept('e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 f3')).toBe(false)
    expect(kept('e4 e5 Nf3 d6 d4 exd4 Nxd4 g6', 'b')).toBe(false)
    expect(kept('e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Bg5', 'b')).toBe(true)
  })
})

describe('mastery', () => {
  it('counts one step for each thing done', () => {
    expect(standing(undefined, [], 0)).toMatchObject({ stars: [false, false, false], level: 1, steps: 0, next: 1 })
    expect(standing({ learned: 1, clean: ['a'] }, [], 0)).toMatchObject({ stars: [true, false, false], level: 2, steps: 1, next: 3 })
    expect(standing({ learned: 1, clean: ['a', 'b', 'c'], fixed: 1, wins: 3 }, [{ learned: 1, clean: ['a'] }, undefined], 4)).toMatchObject({ stars: [true, true, true], level: 5, steps: 10, next: 15 })
    expect([1, 2, 3, 4, 5].map(stepsAt)).toEqual([0, 1, 3, 6, 10])
  })
  it('counts a line once when a variation has the same one', () => {
    const m = { line: [{ san: 'e4' }] as LineMove[], learned: 1, clean: ['a'] }
    expect(standing(m, [m, { ...m, line: [{ san: 'd4' }] as LineMove[] }], 0).steps).toBe(2)
  })
  it('needs four moves of the line before a game counts', () => {
    const line = 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3'.split(' ').map((san) => ({ san }))
    expect(keptTo(line, 'w', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4'.split(' '))).toBe(false)
    expect(standing({ wins: 64 }, [], 0).steps).toBe(3)
  })
  it('counts only real wins since the line was learned, played with it', () => {
    const line = 'e4 e5 Nf3 d6 d4 exd4 Nxd4'.split(' ').map((san) => ({ san }) as LineMove)
    const row = { name: PHILIDOR, side: 'w' as const }
    const games = [game('e4 e5 Nf3 d6 d4 exd4 Nxd4', 'win', { endTime: 99 }), game('e4 e5 Nf3 d6 d4 exd4 Nxd4', 'win', { endTime: 101 }), game('e4 e5 Nf3 d6 c3', 'win', { endTime: 101 }),
      game('e4 e5 Nf3 d6 d4 exd4 Nxd4', 'loss', { endTime: 101 }), game('e4 e5 Nf3 d6 d4 exd4 Nxd4', 'win', { endTime: 101, side: 'b' })]
    expect(winsWith({ line, learned: 100_000 }, row, games)).toBe(1)
    expect(winsWith({ line }, row, games)).toBe(0)
  })
})

describe('the sample', () => {
  const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/sample/${f}`, import.meta.url), 'utf8'))
  const { history, habits } = read('coach.json') as CoachData
  const { moves, lines } = read('openings.json') as { moves: string[]; lines: Record<string, LineMove[]> }
  const past = history.map((g, i) => ({ ...g, url: '', line: moves[i].split(' ') }))
  const rows = openingStats(history).filter((r) => r.verdict !== 'early').flatMap((r) => [r, ...learnable(history, r)])
  it('has the first moves of every game', () => {
    expect(moves).toHaveLength(history.length)
    expect(past.every((g) => g.line.length === Math.min(30, g.line.length) && g.line.length <= g.moves * 2)).toBe(true)
  })
  it('has a legal line of 8 to 10 moves for every opening, without a repeated mistake', () => {
    expect(Object.keys(lines).sort()).toEqual(rows.map(masteryKey).sort())
    const wrong = new Set(habits.map((h) => h.id))
    for (const row of rows) {
      const c = new Chess()
      let mine = 0
      for (const m of lines[masteryKey(row)]) {
        const key = positionKey(c.fen())
        if (c.turn() === row.side && ++mine > 2) expect(wrong.has(`${key}|${m.uci}`), `${row.name} ${m.san}`).toBe(false)
        expect(c.move(m.san).lan).toBe(m.uci)
        expect(m.games).toBeLessThanOrEqual(m.of)
      }
      expect(mine).toBeGreaterThanOrEqual(8)
      expect(mine).toBeLessThanOrEqual(10)
    }
  })
  it('names no one', () => expect(JSON.stringify({ moves, lines })).not.toMatch(/wardelias|chess\.com/i))
  it('adds up to all games of an opening at the first move', () => {
    const row = rows[0]
    const games = gamesIn(row, past)
    expect(nextMoves(games, 0).reduce((n, m) => n + m.games, 0)).toBe(row.games)
  })
})
