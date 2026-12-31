import type { Outcome } from './review.ts'

/** What training is worth. A miss costs nothing. */
export const XP = { clean: 10, helped: 5, playedOut: 10, boss: 50, habit: 100, lesson: 40, remembered: 20 }
/** Extra for each first-try answer in a row after the first, up to a limit. */
const COMBO = 2
const COMBO_MAX = 10

/** First-try answers in a row. A skipped position doesn't count either way. */
export const nextCombo = (combo: number, o: Outcome) => (o === 'clean' ? combo + 1 : o === 'skipped' ? combo : 0)

/** `combo` includes this answer. */
export function xpFor(o: Outcome, combo: number): number {
  if (o === 'clean') return XP.clean + Math.min(COMBO_MAX, COMBO * Math.max(0, combo - 1))
  return o === 'helped' ? XP.helped : 0
}

/** XP needed to reach a level: 0, 50, 150, 300, 500 and so on. */
export const xpAt = (level: number) => 25 * level * (level - 1)

export function levelOf(xp: number) {
  let level = 1
  while (xp >= xpAt(level + 1)) level++
  return { level, into: xp - xpAt(level), size: xpAt(level + 1) - xpAt(level) }
}

/** Three stars: every move first try. Two: all solved. One: at least half. */
export function starsFor(outcomes: Outcome[]): 0 | 1 | 2 | 3 {
  const counted = outcomes.filter((o) => o !== 'skipped')
  const solved = counted.filter((o) => o !== 'shown').length
  if (!counted.length || solved * 2 < counted.length) return 0
  if (solved < counted.length) return 1
  return counted.every((o) => o === 'clean') ? 3 : 2
}

const pad = (n: number) => String(n).padStart(2, '0')
/** A calendar day where the player is, as `2026-12-30`. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const shift = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)
const monday = (d: Date) => shift(d, -((d.getDay() + 6) % 7))

/** Training days in a row. One day off in each week, Monday to Sunday, doesn't break it. Today never counts as a miss. */
export function streak(days: string[], now: Date): number {
  const trained = new Set(days)
  const first = [...trained].sort()[0]
  if (!first) return 0
  const rested = new Set<string>()
  let count = trained.has(dayKey(now)) ? 1 : 0
  for (let d = shift(now, -1); dayKey(d) >= first; d = shift(d, -1)) {
    if (trained.has(dayKey(d))) { count++; continue }
    const week = dayKey(monday(d))
    if (rested.has(week)) break
    rested.add(week)
  }
  return count
}

export type DayState = 'trained' | 'rest' | 'today' | 'ahead' | 'off'

/** This week, Monday first. The first day off is the free rest day. */
export function thisWeek(days: string[], now: Date): { key: string; state: DayState }[] {
  const trained = new Set(days)
  const first = [...trained].sort()[0] ?? dayKey(now)
  const today = dayKey(now)
  let rested = false
  return Array.from({ length: 7 }, (_, i) => {
    const key = dayKey(shift(monday(now), i))
    if (trained.has(key)) return { key, state: 'trained' }
    if (key >= today) return { key, state: key === today ? 'today' : 'ahead' }
    // Days before the player started aren't days off.
    if (key < first || rested) return { key, state: 'off' }
    rested = true
    return { key, state: 'rest' }
  })
}
