import { buildBosses, type BossKey } from '../core/bosses.ts'
import { isCurrent, openHabits, type CoachData } from '../core/habits.ts'
import { dayKey } from '../core/levels.ts'
import { findOpening } from '../core/repertoire.ts'
import { allPuzzles, habitPuzzles, pickSet, puzzlesFor, resume, todaysFive, unsolved, type Daily, type Puzzle } from '../core/training.ts'
import { openingTrouble } from '../core/trouble.ts'
import type { GameSummary } from '../core/types.ts'
import type { Training } from './hooks.ts'
import { BOSS } from './Monster.tsx'

const CAUSE: Record<string, string> = {
  hung: 'Hung pieces', tactic: 'Missed tactics', opening: 'Bad openings', endgame: 'Weak endgames', outplayed: 'Slowly outplayed',
  rushed: 'Rushed moves', time: 'Time trouble', thrown: 'Thrown wins',
}

export interface TrainingSet {
  kind: 'today' | 'more' | 'habits' | 'opening' | 'boss' | 'cause' | 'one'
  title: string
  /** Everything the set is drawn from. */
  all: Puzzle[]
  round: Puzzle[]
  boss?: BossKey
  /** Positions still to solve when the set began. */
  left: number
  /** The day a set of today's 5 belongs to, and its answers so far. */
  daily?: Daily
}

interface Source { games: GameSummary[]; coach: CoachData | null; training: Training }

/** Turns the last part of a `/train/...` address into positions to play. */
export function findSet(set: string | null, { games, coach, training: { progress, roster, play } }: Source): TrainingSet {
  const habits = coach?.habits ?? []
  const count = (all: Puzzle[]) => unsolved(all, progress).length
  const finish = (kind: TrainingSet['kind'], title: string, all: Puzzle[], boss?: BossKey): TrainingSet => ({ kind, title, all, round: pickSet(all, progress), boss, left: count(all) })
  if (!set || set === 'more') {
    const blunders = allPuzzles(games)
    const today = play.today?.day === dayKey(new Date()) ? play.today : undefined
    if (!set && today) {
      const daily = resume(today, progress)
      return { kind: 'today', title: 'Today\'s 5', all: blunders, round: daily.puzzles, left: count(blunders), daily }
    }
    return { kind: set ? 'more' : 'today', title: set ? 'Five more' : 'Today\'s 5', all: blunders, round: todaysFive(habitPuzzles(habits.filter(isCurrent)), blunders, progress, Date.now()), left: count(blunders) }
  }
  if (set.startsWith('habit')) {
    const top = openHabits(habits, (h) => Boolean(progress.get(h.key)?.solved))
    const all = habitPuzzles(top.some((h) => habitPuzzles([h], set).length) ? top : habits, set)
    // Opened from one habit: start there, solved or not, then the ones still to do.
    const rest = pickSet(set === 'habits' ? all : all.slice(1), progress)
    return { kind: 'habits', title: 'Your habits', all, round: set === 'habits' ? rest : [all[0], ...rest].filter(Boolean).slice(0, 5), left: count(all) }
  }
  if (set.startsWith('opening-')) {
    const row = findOpening(coach?.history ?? [], set)
    const all = row ? openingTrouble(row, habits, games) : []
    const left = pickSet(all, progress)
    return { kind: 'opening', title: row?.name ?? 'Opening', all, round: left.length ? left : all, left: count(all) }
  }
  if (set.startsWith('boss-')) {
    const key = set.slice(5) as BossKey
    const boss = buildBosses(games, progress, roster).find((b) => b.key === key)
    return finish('boss', BOSS[key]?.name ?? 'Boss', boss && boss.state !== 'locked' ? boss.positions : [], key)
  }
  if (CAUSE[set]) return finish('cause', CAUSE[set], puzzlesFor(games, set))
  const one = puzzlesFor(games, set)
  return { kind: 'one', title: 'One position', all: one, round: one, left: count(one) }
}
