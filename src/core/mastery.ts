import type { PastGame } from './history.ts'
import { heldUp, type Lesson, type Taught } from './lesson.ts'
import { gamesIn, lineKey, openingBranches, OTHER_LINES, type OpeningStats } from './repertoire.ts'

/** What's saved about one opening or variation. Nothing that was reached is ever taken back. */
export interface Mastery {
  /** The lesson to learn or practise. */
  lesson?: Lesson
  /** When a lesson was first played from memory without a miss, in ms. */
  learned?: number
  /** Days with such a run of this lesson, as `2026-12-30`. */
  clean?: string[]
  /** Lessons learned, and lessons still known on another day. Missing in data saved before there was more than one. */
  done?: number
  kept?: number
  /** Every position from the learned lessons. */
  taught?: Taught
  /** When every mistake found so far was solved, in ms. */
  fixed?: number
  /** Real games won since the first lesson without slipping on anything learned. */
  wins?: number
}

/** Wins that earn the third star. */
export const WINS = 3
/** A win after fewer moves than this says little about the opening. */
export const LASTED = 8

export interface Standing {
  /** Learned a lesson, fixed the mistakes, won with it. */
  stars: [boolean, boolean, boolean]
  level: number
  /** Steps done, and how many the next level takes. */
  steps: number
  next: number
}

/** Steps needed for a level: 0, 1, 3, 6, 10 and so on. */
export const stepsAt = (level: number) => (level * (level - 1)) / 2

export const lessonsDone = (m?: Mastery) => m?.done ?? (m?.learned ? 1 : 0)
export const lessonsKept = (m?: Mastery) => m?.kept ?? ((m?.clean?.length ?? 0) > 1 ? 1 : 0)

/** One step for each lesson learned, each lesson remembered on another day, each mistake solved and each of the first real wins. */
export function standing(own: Mastery | undefined, variations: (Mastery | undefined)[], solved: number): Standing {
  const steps = [own, ...variations].reduce((n, m) => n + lessonsDone(m) + lessonsKept(m), 0) + solved + Math.min(WINS, own?.wins ?? 0)
  let level = 1
  while (steps >= stepsAt(level + 1)) level++
  return { stars: [Boolean(own?.learned), Boolean(own?.fixed), (own?.wins ?? 0) >= WINS], level, steps, next: stepsAt(level + 1) }
}

/** Real games won since the first lesson, without slipping on anything learned. */
export const winsWith = (m: Mastery, row: Pick<OpeningStats, 'name' | 'side'>, games: PastGame[]) =>
  !m.learned || !m.taught ? 0 : gamesIn(row, games).filter((g) => g.endTime * 1000 > m.learned! && g.result === 'win' && g.moves >= LASTED && heldUp(m.taught!, row.side, g.line)).length

/** The variations with enough games for a lesson of their own. */
export const learnable = (history: Parameters<typeof openingBranches>[0], row: OpeningStats) =>
  openingBranches(history, row).filter((b) => b.verdict !== 'early' && b.name !== OTHER_LINES)

export const masteryKey = lineKey
