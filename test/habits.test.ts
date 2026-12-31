import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { MISTAKE } from '../src/core/analyze.ts'
import { beforeAfter, confirmHabits, DEEP, findRepeats, habitStatus, settledAfter, isCurrent, openHabits, track, trackHabits, type CoachData, type Habit, type Visit } from '../src/core/habits.ts'
import { findLeaks, toPast, type PastGame } from '../src/core/history.ts'
import { habitHeadline } from '../src/core/story.ts'
import { positionKey } from '../src/core/training.ts'
import type { RawGame, Result } from '../src/core/types.ts'
import { mistake } from './make.ts'

let n = 0
const game = (line: string, over: Partial<PastGame> = {}): PastGame => {
  n++
  return { id: `g${n}`, url: `u${n}`, side: 'w', result: 'win', timeClass: 'rapid', endTime: n, opening: 'King\'s Pawn Opening', moves: 30, line: line.split(' '), ...over }
}
const C3 = 'e4 e5 Nf3 Bc5 c3'
const times = (count: number, line: string) => Array.from({ length: count }, () => game(line))

/** Scores a position by the moves that led there, in centipawns for White. */
function fakeEngine(scores: Record<string, { cp: number; best: string }>) {
  const table = new Map(Object.entries(scores).map(([line, s]) => {
    const c = new Chess()
    if (line) line.split(' ').forEach((m) => c.move(m))
    return [positionKey(c.fen()), s]
  }))
  const asked: { key: string; depth: number }[] = []
  return {
    asked,
    evaluate: async (fen: string, limit: { depth: number }) => {
      asked.push({ key: positionKey(fen), depth: limit.depth })
      const s = table.get(positionKey(fen))
      // Anywhere else, whatever was played is best and costs nothing.
      return { score: s?.cp ?? 30, pv: [s?.best ?? new Chess(fen).moves({ verbose: true })[0].lan], depth: limit.depth }
    },
  }
}
// +1.75 is a 65.6% win chance, +0.65 is 56%: a slip of 9.6 points, below what the main analysis records.
const c3Costs = (after: number) => ({ 'e4 e5 Nf3 Bc5': { cp: 175, best: 'f3e5' }, [C3]: { cp: after, best: 'd7d6' } })

describe('finding habits', () => {
  it('finds a repeated slip that is too small to be a mistake', async () => {
    const engine = fakeEngine(c3Costs(65))
    const { habits } = await confirmHabits(await findRepeats(times(4, C3)), engine)
    const habit = habits.find((h) => h.mistake.san === 'c3')!
    expect(habit).toMatchObject({ times: 4, visits: 4, free: 'pawn' })
    expect(habit.mistake.before - habit.mistake.after).toBeLessThan(MISTAKE)
    expect(habit.mistake.bestSan).toBe('Nxe5')
    expect(habit.mistake.note).toBe('Nxe5 takes a free pawn.')
    expect(habitHeadline(habit)).toBe('You\'ve passed up a free pawn 4 times')
    // The bar for ordinary mistakes stays where it was.
    expect(MISTAKE).toBe(10)
  })
  it('counts how often the position came up as well', async () => {
    const [c3] = (await findRepeats([...times(3, C3), ...times(2, 'e4 e5 Nf3 Bc5 Nxe5')])).filter((r) => r.san === 'c3')
    expect(c3.seen).toHaveLength(5)
    expect(c3.seen.filter((v) => v.san === 'c3')).toHaveLength(3)
  })
  it('sees the same position through another move order', async () => {
    const repeats = await findRepeats([...times(2, 'd4 d5 c4 e6 Nc3 Nf6 Bg5'), game('c4 e6 d4 d5 Nc3 Nf6 Bg5')])
    expect(repeats.find((r) => r.san === 'Bg5')?.seen).toHaveLength(3)
  })
  it('finds the shared lines the same way without following every game', async () => {
    const games = [...times(4, C3), ...times(3, 'd4 d5 c4 e6 Nc3'), game('e4 e5 Nf3 Nc6'), game('c4 e6')]
    expect(await findRepeats(games, { common: true })).toEqual(await findRepeats(games))
  })
  it('needs three games', async () => {
    expect(await findRepeats(times(2, C3))).toEqual([])
  })
  it('drops a repeat that costs under 5 points', async () => {
    const { habits } = await confirmHabits(await findRepeats(times(5, C3)), fakeEngine(c3Costs(130)))
    expect(habits).toEqual([])
  })
  it('finds a habit that a shallow look takes for the best move', async () => {
    const deep = fakeEngine(c3Costs(65))
    // Until depth 15, this engine recommends the habit move itself and sees no cost.
    const shallow = fakeEngine({ 'e4 e5 Nf3 Bc5': { cp: 70, best: 'c2c3' }, [C3]: { cp: 70, best: 'd7d6' } })
    const engine = { evaluate: (fen: string, limit: { depth: number }) => (limit.depth < 15 ? shallow : deep).evaluate(fen, limit) }
    const { habits } = await confirmHabits(await findRepeats(times(4, C3)), engine)
    expect(habits.map((h) => h.mistake.san)).toContain('c3')
  })
  it('gives the same answer however many engines share the work', async () => {
    const repeats = await findRepeats([...times(12, C3), ...times(3, 'd4 d5 c4 e6 Nc3')])
    const one = await confirmHabits(repeats, fakeEngine(c3Costs(65)))
    const helper = { ...fakeEngine(c3Costs(65)), leave: (checked: number) => checked >= 2 }
    const two = await confirmHabits(repeats, [fakeEngine(c3Costs(65)), helper])
    expect(two.habits).toEqual(one.habits)
    expect(Object.keys(two.checks).sort()).toEqual(Object.keys(one.checks).sort())
  })
  it('looks at repeated positions only, and deeply before calling one a habit', async () => {
    const engine = fakeEngine(c3Costs(65))
    await confirmHabits(await findRepeats([...times(3, C3), game('d4 d5 c4')]), engine)
    const c = new Chess()
    c.move('d4')
    c.move('d5')
    expect(engine.asked.some((a) => a.key === positionKey(c.fen()))).toBe(false)
    c.reset()
    C3.split(' ').forEach((m) => c.move(m))
    expect(engine.asked.filter((a) => a.key === positionKey(c.fen())).map((a) => a.depth)).toEqual([8, 12, 18, 20])
    expect(DEEP.depth).toBeGreaterThanOrEqual(18)
  })
  it('knows the top habits long before every move is checked', async () => {
    // One habit, and plenty of harmless moves that have to be checked as well.
    const lines = ['d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5 Nb3 Be7', 'c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2 Nb6 Nf3 Nc6 O-O Be7', 'e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 f4 c5 Nf3 Nc6 Be3 cxd4', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6']
    const repeats = await findRepeats([...times(5, C3), ...lines.flatMap((l) => [...times(3, l), ...times(3, l).map((g) => ({ ...g, side: 'b' as const }))])])
    expect(repeats.length).toBeGreaterThan(settledAfter(1) + 3)
    const at: [number, string[]][] = []
    const { habits, checks } = await confirmHabits(repeats, fakeEngine(c3Costs(65)), { onSettled: (done, found) => at.push([done, found.map((h) => h.mistake.san)]) })
    expect(at).toEqual([[settledAfter(1) + 1, ['c3']]])
    expect(habits.map((h) => h.mistake.san)).toEqual(['c3'])
    expect(Object.keys(checks)).toHaveLength(repeats.length)
    // Saved answers say nothing about what's still to come.
    let again = 0
    await confirmHabits(repeats, fakeEngine(c3Costs(65)), { checks, onSettled: () => again++ })
    expect(again).toBe(0)
  })
  it('doesn\'t ask the engine twice', async () => {
    const repeats = await findRepeats(times(3, C3))
    const { checks } = await confirmHabits(repeats, fakeEngine(c3Costs(65)))
    const again = fakeEngine(c3Costs(65))
    expect((await confirmHabits(repeats, again, { checks })).habits).toHaveLength(1)
    expect(again.asked).toEqual([])
  })
  it('knows which other moves were fine', async () => {
    const engine = fakeEngine({ ...c3Costs(65), 'e4 e5 Nf3 Bc5 Nc3': { cp: 150, best: 'd7d6' }, 'e4 e5 Nf3 Bc5 h3': { cp: 60, best: 'd7d6' } })
    const { habits } = await confirmHabits(await findRepeats([...times(3, C3), game('e4 e5 Nf3 Bc5 Nxe5'), game('e4 e5 Nf3 Bc5 Nc3'), game('e4 e5 Nf3 Bc5 h3')]), engine)
    expect(habits[0].seen.map((v) => [v.san, v.good])).toEqual([['c3', false], ['c3', false], ['c3', false], ['Nxe5', true], ['Nc3', true], ['h3', false]])
  })
  it('keeps following a habit that has become rare', async () => {
    const games = [game(C3), ...times(3, 'e4 e5 Nf3 Bc5 Nxe5')]
    expect((await findRepeats(games)).some((r) => r.san === 'c3')).toBe(false)
    const c = new Chess()
    'e4 e5 Nf3 Bc5'.split(' ').forEach((m) => c.move(m))
    expect((await findRepeats(games, { keep: new Set([`${positionKey(c.fen())}|c2c3`]) })).some((r) => r.san === 'c3')).toBe(true)
  })
})

describe('habit status', () => {
  /** b = the habit move, g = a good move, o = another bad one. */
  const seen = (moves: string): Visit[] => [...moves].map((m, i) => ({ id: `${i}`, url: '', endTime: i + 1, timeClass: 'rapid', san: m, uci: m, good: m === 'g' }))
  const status = (before: string, after: string) => habitStatus({ seen: seen(before + after) }, before.length)
  it('says when no real game has reached the position yet', () => expect(status('bbb', '')).toBe('unseen'))
  it('says when it\'s still there', () => {
    expect(status('bbb', 'b')).toBe('still')
    expect(status('bbb', 'o')).toBe('still')
  })
  it('says when it\'s improving', () => {
    expect(status('bbb', 'g')).toBe('improving')
    expect(status('bbb', 'gg')).toBe('improving')
    expect(status('bbb', 'ggb')).toBe('improving')
  })
  it('calls it broken after three good games in a row, and takes that back after a slip', () => {
    expect(status('bbb', 'bggg')).toBe('broken')
    expect(status('bbb', 'gggb')).toBe('improving')
  })
  it('counts before and after', () => {
    const habit = { seen: seen('bbgbgg'), mistake: mistake({ uci: 'b' }) }
    expect(beforeAfter(habit, 3)).toEqual({ before: { times: 2, visits: 3 }, after: { times: 1, visits: 3 } })
  })
})

describe('tracking habits', () => {
  /** One letter per real game: b = the habit move, g = a good move. */
  const habit = (id: string, moves: string) => ({
    id, times: [...moves].filter((m) => m === 'b').length, mistake: mistake({ uci: 'b' }),
    seen: [...moves].map((m, i) => ({ id: `${i}`, url: '', endTime: i + 1, timeClass: 'rapid', san: m, uci: m, good: m === 'g' })),
  }) as Habit
  const ids = (list: { habit: Habit }[]) => list.map((t) => t.habit.id)
  it('has no status before training, then follows the real games', () => {
    expect(track(habit('a', 'bbb'), new Map())).toMatchObject({ status: null, trained: false })
    expect(track(habit('a', 'bbb'), new Map([['a', 3]]))).toMatchObject({ status: 'unseen', trained: true })
    expect(track(habit('a', 'bbbg'), new Map([['a', 3]]))).toMatchObject({ status: 'improving', trained: true })
    expect(track(habit('a', 'bbbggg'), new Map([['a', 3]]))).toMatchObject({ status: 'broken', trained: true })
  })
  it('notices habits that were dropped before', () => {
    expect(track(habit('a', 'bbbggg'), new Map())).toMatchObject({ status: 'broken', trained: false, since: 3 })
  })
  it('never loses sight of a habit that\'s being worked on', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => habit(id, 'bbb'))
    const { now, leaving } = trackHabits([...many, habit('g', 'bbbggg'), habit('h', 'bbbggg')], new Map([['f', 3], ['h', 3]]))
    // Five to work on, and the sixth because it was trained.
    expect(ids(now)).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
    expect(ids(leaving)).toEqual(['h', 'g'])
  })
})

describe('history', () => {
  const past = (count: number, over: Partial<PastGame>) => Array.from({ length: count }, () => game(C3, over))
  it('reads the first 15 moves from a PGN without its clocks', () => {
    const line = Array.from({ length: 40 }, (_, i) => `${i % 2 ? `${(i >> 1) + 1}... ` : `${(i >> 1) + 1}. `}Nf3 {[%clk 0:09:5${i % 10}]}`).join(' ')
    const raw = { url: '', uuid: 'x', pgn: `[Event "B"]\n[White "Ann"]\n\n${line} 1-0`, time_control: '600', time_class: 'rapid', end_time: 1, rated: true, rules: 'chess',
      white: { username: 'Ann', rating: 1, result: 'win' }, black: { username: 'Bob', rating: 1, result: 'resigned' } } as RawGame
    expect(toPast(raw, 'ann')).toMatchObject({ moves: 20, result: 'win' })
    expect(toPast(raw, 'ann').line).toHaveLength(30)
  })
  it('marks a gap with few games behind it as an early sign', () => {
    const games = [...past(12, { moves: 70, result: 'loss' }), ...past(40, { moves: 25, result: 'win' as Result })].map((g, i) => ({ ...g, endTime: i * 86_400 }))
    expect(findLeaks(games, 'rapid')).toMatchObject([{ key: 'long', value: 0, against: 100, games: 12, rest: 40, early: true }])
  })
})

describe('habits in play', () => {
  const { habits } = JSON.parse(readFileSync('public/sample/coach.json', 'utf8')) as CoachData
  const current = habits.filter(isCurrent)
  it('brings the next five once all five are solved, and keeps the solved ones', () => {
    const top = current.slice(0, 5)
    expect(openHabits(habits, () => false)).toEqual(top)
    expect(openHabits(habits, (h) => top.indexOf(h) >= 0 && top.indexOf(h) < 4)).toEqual(top)
    expect(openHabits(habits, (h) => top.includes(h))).toEqual(current.slice(0, 10))
    expect(openHabits(habits, () => true)).toEqual(current)
  })
})

describe('the sample player', () => {
  const { habits, history } = JSON.parse(readFileSync('public/sample/coach.json', 'utf8')) as CoachData
  it('comes with the two known habits, found by the same code', () => {
    const find = (san: string, best: string) => habits.find((h) => h.mistake.san === san && h.mistake.bestSan === best)
    const c3 = find('c3', 'Nxe5')!
    // Within one game of a separate count that stopped earlier on the last day.
    expect(c3.times).toBe(c3.visits)
    expect(Math.abs(c3.times - 19)).toBeLessThanOrEqual(1)
    expect(find('Bd2', 'Nc3')).toMatchObject({ times: 10, visits: 11 })
    expect(isCurrent(c3)).toBe(true)
    for (const h of habits) expect(h.mistake.before - h.mistake.after).toBeGreaterThanOrEqual(4.9)
  })
  it('names no opponents', () => {
    expect(Object.keys(history[0]).sort()).toEqual(['endTime', 'id', 'moves', 'opening', 'result', 'side', 'timeClass'])
  })
})
