import { findingOf, wordsFor, type Coaching, type PlanDay, type Words } from '../core/coach.ts'
import type { Habit } from '../core/habits.ts'
import { db } from './db.ts'

/** New words are asked for at most this often, whatever comes back. */
const AGAIN = 24 * 60 * 60 * 1000

export const loadWords = async (player: string): Promise<Coaching | null> => (await db.words.get(player))?.coaching ?? null

/**
 * Asks the server to word these habits, unless the saved words still fit. Sends the positions, moves and counts, never who played them.
 * Returns null when nothing changed: the app has its own text for everything.
 */
export async function fetchWords(player: string, habits: Habit[], signal: AbortSignal): Promise<Coaching | null> {
  if (!habits.length || !navigator.onLine) return null
  const saved = await db.words.get(player)
  const old = saved?.coaching ?? null
  if (saved && Date.now() - saved.asked < AGAIN) return null
  if (habits.every((h) => wordsFor(h, old).ai)) return null
  await db.words.put({ player, asked: Date.now(), coaching: old })
  const res = await fetch('/api/coach', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ findings: habits.map(findingOf) }), signal })
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null
  const answer = (await res.json()) as { words: (Words | null)[]; plan: (PlanDay | null)[] }
  const words = { ...old?.words }
  habits.forEach((h, i) => { if (answer.words[i]) words[h.id] = answer.words[i] })
  const coaching: Coaching = { words, of: habits.map((h) => h.id), plan: answer.plan }
  await db.words.put({ player, asked: Date.now(), coaching })
  return coaching
}
