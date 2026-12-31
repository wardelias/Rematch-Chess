import { dayKey } from '../core/levels.ts'
import { review, type Outcome, type Progress } from '../core/review.ts'
import { dailyDone, type Daily, type Puzzle } from '../core/training.ts'
import { db, type About, type SavedCard, type SavedPlay } from './db.ts'

const cardKey = (player: string, position: string) => `${player}|${position}`
// The oldest cards don't say whether they were solved, so those positions come up once more.
const read = ({ due, solved, at, unclear }: SavedCard): Progress => ({ due, solved: solved ?? false, at, unclear })

export async function loadProgress(player: string): Promise<Map<string, Progress>> {
  const cards = await db.cards.where('player').equals(player).toArray()
  return new Map(cards.map((c) => [c.key.slice(player.length + 1), read(c)]))
}

export interface SolvedPosition { key: string; at?: number; about?: About }

/** Everything the player has solved, newest first. */
export async function loadSolved(player: string): Promise<SolvedPosition[]> {
  const cards = await db.cards.where('player').equals(player).filter((c) => c.solved === true).toArray()
  return cards.map((c) => ({ key: c.key.slice(player.length + 1), at: c.at, about: c.about })).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
}

let asked = false
/** Asks the browser not to clear saved progress when it runs low on space. */
export function keepStorage() {
  if (asked) return
  asked = true
  navigator.storage?.persist?.().catch(() => {})
}

/** Records an answer and returns what's now known about the position. */
export async function record(player: string, puzzle: Puzzle, outcome: Outcome, now = new Date()): Promise<Progress> {
  const key = cardKey(player, puzzle.key)
  const next = await db.transaction('rw', db.cards, async () => {
    const saved = await db.cards.get(key)
    const next = review(saved && read(saved), outcome, now)
    const { mistake, habit, game } = puzzle
    await db.cards.put({ key, player, ...next, about: { mistake, opening: habit?.opening ?? game?.opening ?? '' } })
    return next
  })
  if (next.solved) keepStorage()
  return next
}

/** Saves today's 5 as it stands, and the day once every answer is in. */
export const saveDaily = (player: string, today: Daily) => updatePlay(player, (p) => ({ today, ...(dailyDone(today) && { fives: addDay(p.fives, today.day) }) }))

/** Saves an answer in today's 5. */
export const recordDaily = (player: string, day: string, index: number, outcome: Outcome) => updatePlay(player, (p) => {
  if (p.today?.day !== day) return {}
  const today = { ...p.today, outcomes: p.today.outcomes.map((o, i) => (i === index ? outcome : o)) }
  return { today, ...(dailyDone(today) && { fives: addDay(p.fives, day) }) }
})
export const addDay = (days: string[] | undefined, day: string) => [...new Set([...(days ?? []), day])]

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
  days: addDay(p.days, dayKey(now)),
}))
