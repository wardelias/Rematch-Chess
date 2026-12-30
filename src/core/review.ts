/** Days until a position comes back, one step further for each first-try answer. */
export const LADDER = [1, 3, 7, 21]

/** `clean` = first try, `helped` = after a hint or a wrong try, `skipped` = the position turned out to have no clear answer. */
export type Outcome = 'clean' | 'helped' | 'shown' | 'skipped'

/** What this device remembers about a position. Keyed by position, so it counts in every set that contains it. */
export interface Progress {
  /** Which rung of the ladder it is waiting on, from 1. */
  step: number
  due: number
  /** Found the move at least once without being shown it. */
  solved: boolean
  /** Has no clear answer, so it never comes up again. */
  unclear?: boolean
}

/** Midnight at the start of the day, `days` from now, so a position due "tomorrow" is there in the morning. */
function dayFrom(now: Date, days: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).getTime()
}

export function review(old: Progress | undefined, outcome: Outcome, now: Date): Progress {
  const solved = old?.solved ?? false
  if (outcome === 'skipped') return { step: old?.step ?? 1, due: old?.due ?? now.getTime(), solved, unclear: true }
  // Anything but a first-try answer starts the ladder again.
  if (outcome !== 'clean' || !old) return { step: 1, due: dayFrom(now, LADDER[0]), solved: solved || outcome !== 'shown' }
  // Playing it again before it's due is fine, but doesn't prove it stuck.
  if (now.getTime() < old.due) return { ...old, solved: true }
  const step = Math.min(old.step + 1, LADDER.length)
  return { step, due: dayFrom(now, LADDER[step - 1]), solved: true }
}
