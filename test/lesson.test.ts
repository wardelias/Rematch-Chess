import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { CoachData, Habit } from '../src/core/habits.ts'
import type { PastGame } from '../src/core/history.ts'
import { buildLesson, stepsOf, without, type Lesson } from '../src/core/lesson.ts'
import { nextMoves, sharedMoves, startingWith } from '../src/core/tree.ts'
import { learnable, masteryKey, standing, stepsAt, winsWith } from '../src/core/mastery.ts'
import { gamesIn, openingStats } from '../src/core/repertoire.ts'
import { positionKey } from '../src/core/training.ts'
import type { Result } from '../src/core/types.ts'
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
const fenAt = (line: string) => { const c = new Chess(); for (const san of line.split(' ')) c.move(san); return c.fen() }
const at = (line: string) => positionKey(fenAt(line))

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

describe('a lesson', () => {
  const row = { name: PHILIDOR, side: 'w' as const }
  const black = { name: PHILIDOR, side: 'b' as const }
  /** Bc4 on move 3 is costly, d4 is best. */
  const slip = () => engine({ [at('e4 e5 Nf3 d6')]: 'd2d4' }, { [at('e4 e5 Nf3 d6 Bc4')]: -100 })
  const usual = times(12, 'e4 e5 Nf3 d6 Bc4')

  it('teaches the better move where the player keeps going wrong, and says what they played', async () => {
    const l = await buildLesson(row, usual, slip())
    expect(l.branches[0].moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3', 'd6', 'd4'])
    expect(l.branches[0].steps).toMatchObject([{ kind: 'fix', san: 'd4', ply: 4, games: 12, played: 0, instead: { san: 'Bc4', games: 12, cost: 9 } }])
  })
  it('leaves out what the player already plays well', async () => {
    const l = await buildLesson(row, times(12, 'e4 e5 Nf3 d6 d4'), engine({ [at('e4 e5 Nf3 d6')]: 'd2d4' }))
    expect(l.fine).toBe(1)
    expect(stepsOf(l).map((s) => s.key)).not.toContain(at('e4 e5 Nf3 d6'))
  })
  it('leaves a sound choice alone, even when the engine likes another move better', async () => {
    const l = await buildLesson(row, usual, engine({ [at('e4 e5 Nf3 d6')]: 'd2d4' }, { [at('e4 e5 Nf3 d6 Bc4')]: -40 }))
    expect(stepsOf(l).map((s) => s.key)).not.toContain(at('e4 e5 Nf3 d6'))
  })
  it('leaves out what went right in the last three games', async () => {
    const games = [...usual, ...times(3, 'e4 e5 Nf3 d6 d4', 'win', { endTime: 9 })]
    expect(stepsOf(await buildLesson(row, games, slip())).some((s) => s.key === at('e4 e5 Nf3 d6'))).toBe(false)
  })
  it('tells new moves from ones the player has found before', async () => {
    const two = [...times(2, 'e4 e5 Nf3 d6 Bc4'), ...times(1, 'e4 e5 Nf3 d6 Be2')]
    const kind = async (games: PastGame[]) => (await buildLesson(row, games, engine({ [at('e4 e5 Nf3 d6')]: 'd2d4' }, { [at('e4 e5 Nf3 d6 Bc4')]: -100, [at('e4 e5 Nf3 d6 Be2')]: -90 }))).branches[0].steps[0]
    expect(await kind(two)).toMatchObject({ kind: 'new', played: 0 })
    expect(await kind([...two, game('e4 e5 Nf3 d6 d4')])).toMatchObject({ kind: 'settle', played: 1 })
  })
  it('uses the repeated mistakes that are known, with their note', async () => {
    const m = mistake({ ply: 5, side: 'w', fen: fenAt('e4 e5 Nf3 d6'), san: 'Bc4', uci: 'f1c4', bestSan: 'd4', bestUci: 'd2d4', before: 60, after: 52, note: 'Too slow.' })
    const key = at('e4 e5 Nf3 d6')
    const seen = usual.map((g, i) => ({ id: `${g.id}${i}`, url: '', endTime: i, timeClass: 'rapid' as const, san: 'Bc4', uci: 'f1c4', good: false }))
    const games = usual.map((g, i) => ({ ...g, id: `${g.id}${i}` }))
    const h: Habit = { id: `${key}|f1c4`, key, times: 12, visits: 12, opening: PHILIDOR, lead: null, seen, mistake: m, free: null }
    expect((await buildLesson(row, games, engine({}), { habits: [h] })).branches[0].steps[0]).toMatchObject({ kind: 'fix', san: 'd4', instead: { san: 'Bc4', cost: 8, note: 'Too slow.' } })
  })
  it('never repeats what was learned in an earlier lesson', async () => {
    const l = await buildLesson(row, usual, slip(), { learned: new Set([at('e4 e5 Nf3 d6')]) })
    expect(stepsOf(l).map((s) => s.key)).not.toContain(at('e4 e5 Nf3 d6'))
    const first = await buildLesson(row, usual, slip())
    expect(without(first, new Set(stepsOf(first).map((s) => s.key))).branches).toEqual([])
    expect(without(first, new Set())).toEqual(first)
  })
  it('names a reply the player does much worse against', async () => {
    const games = [...times(30, 'e4 e5 Nf3 d6 d4 exd4 Nxd4'), ...times(12, 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4', 'loss')]
    const best = { [at('e4 e5 Nf3 d6')]: 'd2d4', [at('e4 e5 Nf3 d6 d4 exd4')]: 'f3d4', [at('e4 e5 Nf3 Nc6')]: 'f1b5', [at('e4 e5 Nf3 Nc6 Bb5 a6')]: 'b5a4' }
    const l = await buildLesson(row, games, engine(best))
    expect(l.branches.find((b) => b.hard)?.hard).toEqual({ ply: 3, san: 'Nc6', games: 12, won: 0, usual: 71 })
  })
  it('teaches Black too, and every path ends on a move to learn', async () => {
    const l = await buildLesson(black, times(12, 'e4 e5 Nf3 d6 d4 Bg4', 'loss', { side: 'b' }), engine({ [at('e4 e5 Nf3 d6 d4')]: 'e5d4' }, { [at('e4 e5 Nf3 d6 d4 Bg4')]: 100 }))
    expect(l.branches[0].steps[0]).toMatchObject({ san: 'exd4', kind: 'fix', instead: { san: 'Bg4' } })
    for (const b of l.branches) expect(b.moves).toHaveLength(b.steps.at(-1)!.ply + 1)
  })
  it('looks at 24 positions at most, with or without someone counting', async () => {
    const e = engine({})
    const all = 'a3 a4 b3 b4 d3 d4 e3 e4 g3 g4 h3 h4'.split(' ').flatMap((x) => ['a6 h6', 'b6 h6', 'e6 h6'].flatMap((y) => times(3, `Nf3 Nf6 Nc3 Nc6 ${x} ${y.split(' ')[0]} Rg1 ${y.split(' ')[1]} Rh1`)))
    await buildLesson(row, all, e)
    const silent = e.asked
    e.asked = 0
    let last = 0
    await buildLesson(row, all, e, { onLook: (n, of) => { last = n; expect(n).toBeLessThanOrEqual(of) } })
    expect(e.asked).toBe(silent)
    expect(last).toBeLessThanOrEqual(24)
  })
  it('stops when asked to', async () => {
    await expect(buildLesson(row, usual, slip(), { signal: AbortSignal.abort() })).rejects.toThrow()
  })
})

describe('mastery', () => {
  it('counts one step for each thing done', () => {
    expect(standing(undefined, [], 0)).toMatchObject({ stars: [false, false, false], level: 1, steps: 0, next: 1 })
    expect(standing({ learned: 1, done: 1 }, [], 0)).toMatchObject({ stars: [true, false, false], level: 2, steps: 1, next: 3 })
    expect(standing({ learned: 1, done: 2, kept: 1, fixed: 1, wins: 3 }, [{ learned: 1, done: 1 }, undefined], 4)).toMatchObject({ stars: [true, true, true], level: 5, steps: 11, next: 15 })
    expect([1, 2, 3, 4, 5].map(stepsAt)).toEqual([0, 1, 3, 6, 10])
  })
  it('keeps what was reached before there were lessons', () => {
    expect(standing({ learned: 1, clean: ['a'] }, [], 0).steps).toBe(1)
    expect(standing({ learned: 1, clean: ['a', 'b', 'c'] }, [], 0).steps).toBe(2)
  })
  it('counts three wins at most', () => expect(standing({ wins: 64 }, [], 0).steps).toBe(3))
  it('counts only real wins since the first lesson, without a slip on its moves', () => {
    const row = { name: PHILIDOR, side: 'w' as const }
    const taught = { [at('e4 e5 Nf3 d6')]: ['d2d4', 'f1b5'] }
    const won = (line: string, over: Partial<PastGame> = {}) => winsWith({ taught, learned: 100_000 }, row, [game(line, 'win', { endTime: 101, ...over })])
    expect(won('e4 e5 Nf3 d6 d4 exd4')).toBe(1)
    expect(won('e4 e5 Nf3 d6 Bb5+')).toBe(1)
    expect(won('e4 e5 Nf3 d6 c3')).toBe(0)
    expect(won('Nf3 d6 e4 e5 c3')).toBe(0)
    expect(won('e4 e5 Nf3 Nc6 c3')).toBe(1)
    expect(won('e4 e5 Nf3 d6 d4', { endTime: 99 })).toBe(0)
    expect(won('e4 e5 Nf3 d6 d4', { result: 'loss' })).toBe(0)
    expect(won('e4 e5 Nf3 d6 d4', { side: 'b' })).toBe(0)
    expect(won('e4 e5 Nf3 d6 d4', { moves: 7 })).toBe(0)
    expect(winsWith({ learned: 100_000 }, row, [game('e4 e5', 'win', { endTime: 101 })])).toBe(0)
  })
})

describe('the sample', () => {
  const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/sample/${f}`, import.meta.url), 'utf8'))
  const { history, habits } = read('coach.json') as CoachData
  const { moves, lessons } = read('openings.json') as { moves: string[]; lessons: Record<string, Lesson> }
  const past = history.map((g, i) => ({ ...g, url: '', line: moves[i].split(' ') }))
  const rows = openingStats(history).filter((r) => r.verdict !== 'early').flatMap((r) => [r, ...learnable(history, r)])
  it('has the first moves of every game', () => {
    expect(moves).toHaveLength(history.length)
    expect(past.every((g) => g.line.length === Math.min(30, g.line.length) && g.line.length <= g.moves * 2)).toBe(true)
  })
  it('has a lesson for every opening, of legal moves that are never a known mistake', () => {
    expect(Object.keys(lessons).sort()).toEqual(rows.map(masteryKey).sort())
    const wrong = new Set(habits.map((h) => h.id))
    for (const row of rows) {
      const lesson = lessons[masteryKey(row)]
      const steps = stepsOf(lesson)
      expect(new Set(steps.map((s) => s.key)).size).toBe(steps.length)
      expect(lesson.branches.length).toBeLessThanOrEqual(5)
      for (const b of lesson.branches) {
        const c = new Chess()
        const games = gamesIn(row, past)
        b.moves.forEach((m, i) => {
          const step = b.steps.find((s) => s.ply === i)
          if (step) {
            expect(c.turn()).toBe(row.side)
            expect(positionKey(c.fen())).toBe(step.key)
            expect(wrong.has(`${step.key}|${m.uci}`), `${row.name} ${m.san}`).toBe(false)
            expect(step.san).toBe(m.san)
            if (step.instead) {
              expect(step.instead.cost).toBeGreaterThanOrEqual(5)
              expect(step.instead.uci).not.toBe(step.uci)
              expect(step.instead.games).toBeLessThanOrEqual(step.games)
              expect(startingWith(games, b.moves.slice(0, i).map((x) => x.san)).length).toBeGreaterThan(0)
            }
          }
          expect(c.move(m.san).lan).toBe(m.uci)
        })
      }
    }
  })
  it('names no one', () => expect(JSON.stringify({ moves, lessons })).not.toMatch(/wardelias|chess\.com/i))
  it('adds up to all games of an opening at the first move', () => {
    const row = rows[0]
    const games = gamesIn(row, past)
    expect(nextMoves(games, 0).reduce((n, m) => n + m.games, 0)).toBe(row.games)
  })
})
