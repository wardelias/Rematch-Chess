import { createEmptyCard, fsrs, Rating, type Grade } from 'ts-fsrs'
import type { Progress } from '../core/training.ts'
import { db, type SavedCard } from './db.ts'

const scheduler = fsrs({ enable_fuzz: true, enable_short_term: false })
const cardKey = (player: string, position: string) => `${player}|${position}`

/** `clean` = first try, `helped` = after a hint or a wrong try, `skipped` = the position turned out to have no clear answer. */
export type Outcome = 'clean' | 'helped' | 'shown' | 'skipped'
const GRADE: Record<Outcome, Grade> = { clean: Rating.Good, helped: Rating.Hard, shown: Rating.Again, skipped: Rating.Easy }

/** Older cards don't say whether they were solved, but one that was only ever shown has a stability below a day. */
const wasSolved = (c: SavedCard) => c.solved ?? c.card.stability >= 1

export async function loadProgress(player: string): Promise<Map<string, Progress>> {
  const cards = await db.cards.where('player').equals(player).toArray()
  return new Map(cards.map((c) => [c.key.slice(player.length + 1), { due: c.due, solved: wasSolved(c) }]))
}

/** Records an answer and returns when the position comes back. */
export async function record(player: string, position: string, outcome: Outcome): Promise<Date> {
  const key = cardKey(player, position)
  const now = new Date()
  const saved = await db.cards.get(key)
  const { card } = scheduler.next(saved?.card ?? createEmptyCard(now), now, GRADE[outcome])
  // Once solved, always solved: a later miss brings it back for review, but doesn't undo the progress.
  const solved = outcome !== 'shown' || Boolean(saved && wasSolved(saved))
  await db.cards.put({ key, player, due: card.due.getTime(), card, solved })
  return card.due
}
