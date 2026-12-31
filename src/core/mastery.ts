import type { PastGame } from './history.ts'
import { keptTo, sameLine, type LineMove } from './lines.ts'
import { gamesIn, lineKey, openingBranches, OTHER_LINES, type OpeningStats } from './repertoire.ts'

/** What's saved about one opening or variation. Nothing in here is ever taken back. */
export interface Mastery {
  line?: LineMove[]
  /** When the line was first played from memory without a miss, in ms. */
  learned?: number
  /** Days with such a run, as `2026-12-30`. */
  clean?: string[]
  /** When every mistake found so far was solved, in ms. */
  fixed?: number
  /** Real games won with the line since it was learned. */
  wins?: number
}

/** Wins with the line that earn the third star. */
export const WINS = 3

export interface Standing {
  /** Learned the line, fixed the mistakes, won with it. */
  stars: [boolean, boolean, boolean]
  level: number
  /** Steps done, and how many the next level takes. */
  steps: number
  next: number
}

/** Steps needed for a level: 0, 1, 3, 6, 10 and so on. */
export const stepsAt = (level: number) => (level * (level - 1)) / 2

const lineSteps = (m?: Mastery) => (m?.learned ? 1 : 0) + ((m?.clean?.length ?? 0) > 1 ? 1 : 0)

/** One step for each line learned, each line remembered on another day, each mistake solved and each of the first real wins with the line. */
export function standing(own: Mastery | undefined, variations: (Mastery | undefined)[], solved: number): Standing {
  // The same line under two names counts once.
  const lines = [own, ...variations].filter((m, i, all) => !all.slice(0, i).some((x) => sameLine(x?.line, m?.line)))
  const steps = lines.reduce((n, m) => n + lineSteps(m), 0) + solved + Math.min(WINS, own?.wins ?? 0)
  let level = 1
  while (steps >= stepsAt(level + 1)) level++
  return { stars: [Boolean(own?.learned), Boolean(own?.fixed), (own?.wins ?? 0) >= WINS], level, steps, next: stepsAt(level + 1) }
}

/** Real games won since the line was learned in which the player kept to it. */
export const winsWith = (m: Mastery, row: Pick<OpeningStats, 'name' | 'side'>, games: PastGame[]) =>
  !m.learned || !m.line ? 0 : gamesIn(row, games).filter((g) => g.endTime * 1000 > m.learned! && g.result === 'win' && keptTo(m.line!, row.side, g.line)).length

/** The variations with enough games for a line of their own. */
export const learnable = (history: Parameters<typeof openingBranches>[0], row: OpeningStats) =>
  openingBranches(history, row).filter((b) => b.verdict !== 'early' && b.name !== OTHER_LINES)

export const masteryKey = lineKey
