import { dayKey } from '../core/levels.ts'
import { review, type Outcome, type Progress } from '../core/review.ts'
import { db, type SavedCard, type SavedPlay } from './db.ts'

const cardKey = (player: string, position: string) => `${player}|${position}`
// The oldest cards don't say whether they were solved, so those positions come up once more.
const read = (c: SavedCard): Progress => ({ step: c.step ?? 1, due: c.due, solved: c.solved ?? false, unclear: c.unclear })

export async function loadProgress(player: string): Promise<Map<string, Progress>> {
  const cards = await db.cards.where('player').equals(player).toArray()
  return new Map(cards.map((c) => [c.key.slice(player.length + 1), read(c)]))
}

/** Records an answer and returns when the position comes back. */
export async function record(player: string, position: string, outcome: Outcome, now = new Date()): Promise<Date> {
  const key = cardKey(player, position)
  const saved = await db.cards.get(key)
  const next = review(saved && read(saved), outcome, now)
  await db.cards.put({ key, player, ...next })
  return new Date(next.due)
}

/** Remembers when work on a habit began, so games played after that can show whether it stuck. */
export async function follow(player: string, habit: string, now = Date.now()) {
  const key = `${player}|${habit}`
  if (!(await db.follow.get(key))) await db.follow.put({ key, player, since: now / 1000 })
}

export async function loadFollowed(player: string): Promise<Map<string, number>> {
  const rows = await db.follow.where('player').equals(player).toArray()
  return new Map(rows.map((r) => [r.key.slice(player.length + 1), r.since]))
}

/** Changes the player's saved game state. Runs one change at a time, so none gets lost. */
export function updatePlay(player: string, change: (p: SavedPlay) => Partial<SavedPlay>): Promise<SavedPlay> {
  return db.transaction('rw', db.play, async () => {
    const old = (await db.play.get(player)) ?? { player }
    const next = { ...old, ...change(old) }
    await db.play.put(next)
    return next
  })
}

/** Adds what training earned. Every answer counts as a training day, right or wrong. */
export const award = (player: string, won: { xp?: number; stars?: number; combo?: number }, now = new Date()) => updatePlay(player, (p) => ({
  xp: (p.xp ?? 0) + (won.xp ?? 0),
  stars: (p.stars ?? 0) + (won.stars ?? 0),
  bestCombo: Math.max(p.bestCombo ?? 0, won.combo ?? 0),
  days: [...new Set([...(p.days ?? []), dayKey(now)])],
}))
