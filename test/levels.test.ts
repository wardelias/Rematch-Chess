import { describe, expect, it } from 'vitest'
import { dayKey, levelOf, nextCombo, starsFor, streak, thisWeek, xpAt, xpFor } from '../src/core/levels.ts'
import { floorFrom, judgePlay } from '../src/core/playout.ts'

// Wednesday, December 30, 2026.
const NOW = new Date(2026, 11, 30, 20)
const day = (ago: number) => dayKey(new Date(2026, 11, 30 - ago))

describe('streak', () => {
  it('counts training days in a row, with or without today', () => {
    expect(streak([], NOW)).toBe(0)
    expect(streak([day(0)], NOW)).toBe(1)
    expect(streak([day(2), day(1)], NOW)).toBe(2)
    expect(streak([day(2), day(1), day(0), day(0)], NOW)).toBe(3)
  })
  it('forgives one day off a week', () => {
    // Monday trained, Tuesday off, today trained.
    expect(streak([day(2), day(0)], NOW)).toBe(2)
    // Two days off in the same week end it.
    expect(streak([day(3), day(0)], NOW)).toBe(1)
    // One off this week (Tuesday) and one last week (Saturday).
    expect(streak([day(5), day(3), day(2), day(0)], NOW)).toBe(4)
  })
  it('survives the change of year and of clocks', () => {
    const now = new Date(2027, 0, 2, 9)
    expect(streak([dayKey(new Date(2026, 11, 31)), dayKey(new Date(2027, 0, 1)), dayKey(now)], now)).toBe(3)
    const spring = new Date(2027, 2, 29, 0, 30)
    expect(streak([dayKey(new Date(2027, 2, 27)), dayKey(new Date(2027, 2, 28)), dayKey(spring)], spring)).toBe(3)
  })
  it('shows the week without blaming anyone for days before they started', () => {
    expect(thisWeek([day(0)], NOW).map((d) => d.state)).toEqual(['off', 'off', 'trained', 'ahead', 'ahead', 'ahead', 'ahead'])
    expect(thisWeek([day(2)], NOW).map((d) => d.state)).toEqual(['trained', 'rest', 'today', 'ahead', 'ahead', 'ahead', 'ahead'])
  })
})

describe('points and levels', () => {
  it('pays more for a combo and nothing is ever taken away', () => {
    expect([1, 2, 3, 20].map((c) => xpFor('clean', c))).toEqual([10, 12, 14, 20])
    expect(xpFor('helped', 0)).toBe(5)
    expect(xpFor('shown', 0)).toBe(0)
  })
  it('ends a combo on a miss, not on a skipped position', () => {
    expect(nextCombo(3, 'clean')).toBe(4)
    expect(nextCombo(3, 'skipped')).toBe(3)
    expect(nextCombo(3, 'helped')).toBe(0)
  })
  it('turns XP into levels', () => {
    expect([1, 2, 3, 4].map(xpAt)).toEqual([0, 50, 150, 300])
    expect(levelOf(0)).toEqual({ level: 1, into: 0, size: 50 })
    expect(levelOf(150)).toEqual({ level: 3, into: 0, size: 150 })
    expect(levelOf(299)).toEqual({ level: 3, into: 149, size: 150 })
  })
  it('gives stars for a set', () => {
    expect(starsFor(['clean', 'clean', 'skipped'])).toBe(3)
    expect(starsFor(['clean', 'helped'])).toBe(2)
    expect(starsFor(['clean', 'shown'])).toBe(1)
    expect(starsFor(['shown', 'shown', 'clean'])).toBe(0)
    expect(starsFor([])).toBe(0)
  })
})

describe('playing it out', () => {
  it('allows a small slip from where it started', () => {
    expect(floorFrom(77.6)).toBe(68)
    expect(judgePlay(77.6, 68, 3)).toBe('on')
    expect(judgePlay(77.6, 67, 3)).toBe('slipped')
    expect(judgePlay(77.6, 80, 1)).toBe('kept')
  })
  it('ends early when the game does', () => {
    expect(judgePlay(80, 100, 4, true)).toBe('kept')
    expect(judgePlay(80, 50, 4, true)).toBe('slipped')
    expect(judgePlay(55, 50, 4, true)).toBe('kept')
  })
})
