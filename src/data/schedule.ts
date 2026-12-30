import { createEmptyCard, fsrs, Rating, type Grade } from 'ts-fsrs'
import { db } from './db.ts'

const scheduler = fsrs({ enable_fuzz: true, enable_short_term: false })
const cardKey = (player: string, position: string) => `${player}|${position}`

export type Outcome = 'clean' | 'helped' | 'shown'
const GRADE: Record<Outcome, Grade> = { clean: Rating.Good, helped: Rating.Hard, shown: Rating.Again }

export async function dueDates(player: string): Promise<Map<string, number>> {
  const cards = await db.cards.where('player').equals(player).toArray()
  return new Map(cards.map((c) => [c.key.slice(player.length + 1), c.due]))
}

/** Records an answer and returns when the position comes back. */
export async function record(player: string, position: string, outcome: Outcome): Promise<Date> {
  const key = cardKey(player, position)
  const now = new Date()
  const saved = await db.cards.get(key)
  const { card } = scheduler.next(saved?.card ?? createEmptyCard(now), now, GRADE[outcome])
  await db.cards.put({ key, player, due: card.due.getTime(), card })
  return card.due
}
