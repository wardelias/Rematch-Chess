import { taughtIn, type Lesson } from '../core/lesson.ts'
import { lessonsDone, lessonsKept, type Mastery } from '../core/mastery.ts'
import type { Side } from '../core/types.ts'
import { dayKey } from '../core/levels.ts'
import { db, type SavedMastery } from './db.ts'
import { addDay, keepStorage } from './schedule.ts'

const keyOf = (player: string, opening: string) => `${player}|${opening}`

/** Saved openings by lineKey. */
export async function loadMastery(player: string): Promise<Map<string, SavedMastery>> {
  const rows = await db.mastery.where('player').equals(player).toArray()
  return new Map(rows.map((r) => [r.key.slice(player.length + 1), r]))
}

function update(player: string, opening: string, change: (m: Mastery) => Mastery): Promise<SavedMastery> {
  const key = keyOf(player, opening)
  return db.transaction('rw', db.mastery, async () => {
    const old = (await db.mastery.get(key)) ?? { key, player }
    const next = { ...old, ...change(old) }
    await db.mastery.put(next)
    return next
  })
}

/** Every position learned with this color, in any opening. */
export async function learnedPositions(player: string, side: Side): Promise<Set<string>> {
  return new Set([...await loadMastery(player)].filter(([key]) => key[0] === side).flatMap(([, m]) => Object.keys(m.taught ?? {})))
}

/** Starts a lesson, unless one is there already. */
export const saveLesson = (player: string, opening: string, lesson: Lesson) => update(player, opening, (m) => (m.lesson ? {} : { lesson, clean: [], done: lessonsDone(m), kept: lessonsKept(m) }))

/** Makes room for the next lesson. What was reached stays. */
export const endLesson = (player: string, opening: string) => update(player, opening, (m) => ({ lesson: undefined, clean: [], done: lessonsDone(m), kept: lessonsKept(m) }))

/** An opening with nothing left to teach has its first star. */
export const saveSound = (player: string, opening: string, now = Date.now()) => update(player, opening, (m) => (m.learned ? {} : { learned: now, done: 0 }))

/** Records a run from memory without a miss. */
export async function saveClean(player: string, opening: string, now = new Date()): Promise<'learned' | 'remembered' | 'again'> {
  let was: 'learned' | 'remembered' | 'again' = 'again'
  await update(player, opening, (m) => {
    const clean = addDay(m.clean, dayKey(now))
    was = !m.clean?.length ? 'learned' : clean.length === 2 && m.clean.length === 1 ? 'remembered' : 'again'
    return {
      learned: m.learned ?? now.getTime(), clean,
      done: lessonsDone(m) + (was === 'learned' ? 1 : 0), kept: lessonsKept(m) + (was === 'remembered' ? 1 : 0),
      taught: { ...m.taught, ...(m.lesson && taughtIn(m.lesson)) },
    }
  })
  keepStorage()
  return was
}

/** Keeps what real games and drills have reached, so it stays when old games or solved mistakes drop out of view. */
export const saveReached = (player: string, opening: string, reached: { fixed: boolean; wins: number }, now = Date.now()) => update(player, opening, (m) => ({
  fixed: m.fixed ?? (reached.fixed ? now : undefined),
  wins: Math.max(m.wins ?? 0, reached.wins),
}))
