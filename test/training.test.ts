import { describe, expect, it } from 'vitest'
import { accept } from '../src/core/accept.ts'
import { review, type Progress } from '../src/core/review.ts'
import { autoStep } from '../src/core/steps.ts'
import { lostCause, pickSet, todaysFive, unsolved } from '../src/core/training.ts'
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
  it('leaves out what isn\'t due yet while there is something new', () => {
    const progress = new Map([['h0', waiting(NOW + 1, { solved: true })], ['b7', waiting(NOW + 1)]])
    expect(keys(todaysFive(habits, blunders, progress, NOW))).toEqual(['h1', 'h2', 'b6', 'b5', 'b4'])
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

describe('review dates', () => {
  const day = (n: number, hour = 0) => new Date(2027, 0, n, hour)
  const days = (p: Progress, from: number) => Math.round((p.due - day(from).getTime()) / 86_400_000)
  it('comes back after 1, 3, 7 and 21 days', () => {
    let at = 1
    let p: Progress | undefined
    const gaps: number[] = []
    for (let i = 0; i < 5; i++) {
      p = review(p, 'clean', day(at, 20))
      gaps.push(days(p, at))
      at += gaps[i]
    }
    expect(gaps).toEqual([1, 3, 7, 21, 21])
  })
  it('starts again after a miss, and keeps what was solved', () => {
    const far = { step: 4, due: day(5).getTime(), solved: true }
    expect(review(far, 'shown', day(5, 9))).toEqual({ step: 1, due: day(6).getTime(), solved: true })
    expect(review(far, 'helped', day(5, 9)).step).toBe(1)
    expect(review(undefined, 'shown', day(5)).solved).toBe(false)
  })
  it('doesn\'t move on for playing it again before it\'s due', () => {
    const p = { step: 2, due: day(9).getTime(), solved: true }
    expect(review(p, 'clean', day(7))).toEqual(p)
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
