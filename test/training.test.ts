import { describe, expect, it } from 'vitest'
import { accept } from '../src/core/accept.ts'
import { review, type Progress } from '../src/core/review.ts'
import { autoStep } from '../src/core/steps.ts'
import { dailyDone, lostCause, pickSet, resume, todaysFive, unsolved, type Daily } from '../src/core/training.ts'
import { keys, puzzle, waiting } from './make.ts'

const NOW = 1000
const ten = Array.from({ length: 10 }, (_, i) => puzzle(`p${i}`))

describe('picking a set', () => {
  it('deals five, new positions before earlier misses', () => {
    expect(keys(pickSet(ten, new Map()))).toEqual(['p0', 'p1', 'p2', 'p3', 'p4'])
    const progress = new Map([['p0', waiting(500)], ['p1', waiting(5000, { solved: true })]])
    expect(keys(pickSet(ten.slice(0, 4), progress))).toEqual(['p2', 'p3', 'p0'])
  })
  it('prefers positions that can still be won and opens with one', () => {
    const set = pickSet([puzzle('lost', 20), puzzle('worse', 47), puzzle('fine', 55), puzzle('better', 80)], new Map())
    expect(keys(set)).toEqual(['fine', 'better', 'worse', 'lost'])
  })
  it('opens with a winnable position even when that one was missed before', () => {
    expect(keys(pickSet([puzzle('missed', 70), puzzle('worse', 47)], new Map([['missed', waiting(5)]])))).toEqual(['missed', 'worse'])
  })
  it('allows one lost cause per set at most', () => {
    const set = pickSet([puzzle('a', 30), puzzle('b', 44.9), puzzle('c', 10), puzzle('d', 45), puzzle('e', 50)], new Map())
    expect(set.filter(lostCause)).toHaveLength(1)
    expect(keys(set)).toEqual(['e', 'd', 'a'])
  })
  it('has nothing left once everything is solved or has no clear answer', () => {
    const progress = new Map<string, Progress>(ten.map((p, i) => [p.key, waiting(5000, i % 2 ? { solved: true } : { unclear: true })]))
    expect(pickSet(ten, progress)).toEqual([])
    expect(unsolved(ten, progress)).toEqual([])
  })
})

describe('today\'s five', () => {
  const habits = ['h0', 'h1', 'h2'].map((k) => puzzle(k, 65))
  const blunders = Array.from({ length: 8 }, (_, i) => puzzle(`b${i}`, 60, i))
  it('takes two habits, the two newest blunders and one earlier miss', () => {
    const set = todaysFive(habits, blunders, new Map([['b0', waiting(NOW - 1)], ['b1', waiting(NOW - 5)]]), NOW)
    expect(keys(set)).toEqual(['h0', 'h1', 'b7', 'b6', 'b1'])
  })
  it('fills gaps with other blunders', () => {
    expect(keys(todaysFive([], blunders, new Map(), NOW))).toEqual(['b7', 'b6', 'b5', 'b4', 'b3'])
  })
  it('never brings back a solved position, however long ago', () => {
    const progress = new Map([...habits, ...blunders].map((p) => [p.key, waiting(0, { solved: true })]))
    expect(todaysFive(habits, blunders, progress, NOW)).toEqual([])
    progress.delete('b3')
    expect(keys(todaysFive(habits, blunders, progress, NOW))).toEqual(['b3'])
  })
  it('holds a miss back until the next day', () => {
    const progress = new Map([['b7', waiting(NOW + 1)], ['h0', waiting(NOW + 1)]])
    const set = keys(todaysFive(habits, blunders, progress, NOW))
    expect(set).toEqual(['h1', 'h2', 'b6', 'b5', 'b4'])
    expect(keys(todaysFive([], [puzzle('b7')], progress, NOW))).toEqual([])
    expect(keys(todaysFive([], [puzzle('b7')], progress, NOW + 1))).toEqual(['b7'])
  })
  it('never repeats a position', () => {
    const set = keys(todaysFive(habits, [...blunders, puzzle('h0', 65, 99)], new Map(), NOW))
    expect(new Set(set).size).toBe(set.length)
  })
})

describe('accepting a move', () => {
  it('takes anything within 5 points, and within 3 for habits', () => {
    expect([0, 5, 5.1, 10, 10.1].map((n) => accept(n))).toEqual(['right', 'right', 'close', 'close', 'wrong'])
    expect([0, 3, 3.1, 9, 10.1].map((n) => accept(n, true))).toEqual(['right', 'right', 'close', 'close', 'wrong'])
  })
})

describe('a day\'s five', () => {
  const daily = (outcomes: Daily['outcomes']): Daily => ({ day: '2027-01-01', puzzles: ten.slice(0, outcomes.length), outcomes })
  it('goes on where it was left', () => {
    const d = daily(['clean', 'shown', null])
    expect(resume(d, new Map())).toEqual(d)
    expect(dailyDone(d)).toBe(false)
    expect(dailyDone(daily(['clean', 'shown', 'skipped']))).toBe(true)
  })
  it('ticks what was solved somewhere else, but not what was missed', () => {
    expect(resume(daily([null, null, null]), new Map([['p0', waiting(0, { solved: true })], ['p1', waiting(0)]])).outcomes).toEqual(['helped', null, null])
  })
})

describe('remembering answers', () => {
  const day = (n: number, hour = 0) => new Date(2027, 0, n, hour)
  it('keeps a position solved for good, first try or not', () => {
    for (const o of ['clean', 'helped'] as const) {
      const p = review(undefined, o, day(1, 20))
      expect(p).toMatchObject({ solved: true, at: day(1, 20).getTime() })
      for (const later of ['shown', 'helped', 'clean'] as const) expect(review(p, later, day(9))).toEqual(p)
    }
  })
  it('brings a miss back the next morning, until it\'s solved', () => {
    const p = review(undefined, 'shown', day(1, 20))
    expect(p).toEqual({ due: day(2).getTime(), solved: false })
    expect(review(p, 'helped', day(2, 9))).toMatchObject({ solved: true, at: day(2, 9).getTime() })
  })
  it('never counts a skipped position as solved', () => {
    expect(review(undefined, 'skipped', day(1))).toMatchObject({ solved: false, unclear: true })
    expect(review(waiting(0, { solved: true }), 'skipped', day(1)).solved).toBe(true)
  })
})

describe('what happens by itself after a move', () => {
  it('stays on a win until the player moves on', () => {
    expect(autoStep({ at: 'right', uci: 'e2e4', chance: 60, shown: false })).toBeNull()
    expect(autoStep({ at: 'right', uci: 'e2e4', chance: 60, shown: true })).toBeNull()
  })
  it('waits after a wrong move, so the reply can sink in', () => {
    expect(autoStep({ at: 'wrong', uci: 'e2e4', reply: 'e7e5', chance: 30, close: false })).toBeNull()
  })
  it('only plays the look back on once it has been opened', () => {
    expect(autoStep({ at: 'recap', uci: 'e2e4', frame: 0, until: 2 })).toEqual({ at: 'recap', uci: 'e2e4', frame: 1, until: 2 })
    expect(autoStep({ at: 'recap', uci: 'e2e4', frame: 2, until: 2 })).toBeNull()
  })
  it('plays the opponent\'s last move, then asks', () => {
    expect(autoStep({ at: 'intro' })).toEqual({ at: 'ask' })
    expect(autoStep({ at: 'ask' })).toBeNull()
  })
})
