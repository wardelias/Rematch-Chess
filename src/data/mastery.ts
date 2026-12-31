import { sameLine, type LineMove } from '../core/lines.ts'
import type { Mastery } from '../core/mastery.ts'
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

/** Other openings of the same color with the very same line. */
const twins = async (player: string, opening: string, line?: LineMove[]) =>
  [...await loadMastery(player)].filter(([key, m]) => key !== opening && key[0] === opening[0] && sameLine(m.line, line))

/** Keeps a new line. One that's there already stays, so what was learned doesn't change. A line known under another name is known here too. */
export async function saveLine(player: string, opening: string, line: LineMove[]): Promise<SavedMastery> {
  const twin = (await twins(player, opening, line)).find(([, m]) => m.learned)?.[1]
  return update(player, opening, (m) => (m.line ? {} : { line, ...(twin && !m.learned && { learned: twin.learned, clean: twin.clean }) }))
}

/** Records a run from memory without a miss. */
export async function saveClean(player: string, opening: string, now = new Date()): Promise<'learned' | 'remembered' | 'again'> {
  let was: 'learned' | 'remembered' | 'again' = 'again'
  const { line } = await update(player, opening, (m) => {
    const clean = addDay(m.clean, dayKey(now))
    was = !m.learned ? 'learned' : clean.length === 2 && m.clean?.length === 1 ? 'remembered' : 'again'
    return { learned: m.learned ?? now.getTime(), clean }
  })
  for (const [key] of await twins(player, opening, line)) await update(player, key, (m) => ({ learned: m.learned ?? now.getTime(), clean: addDay(m.clean, dayKey(now)) }))
  keepStorage()
  return was
}

/** Keeps what real games and drills have reached, so it stays when old games or solved mistakes drop out of view. */
export const saveReached = (player: string, opening: string, reached: { fixed: boolean; wins: number }, now = Date.now()) => update(player, opening, (m) => ({
  fixed: m.fixed ?? (reached.fixed ? now : undefined),
  wins: Math.max(m.wins ?? 0, reached.wins),
}))
