/** `clean` = first try, `helped` = after a hint or a wrong try, `skipped` = the position turned out to have no clear answer. */
export type Outcome = 'clean' | 'helped' | 'shown' | 'skipped'

/** Found the move without being shown it. */
export const solvedIt = (o: Outcome | null | undefined) => o === 'clean' || o === 'helped'

/** What this device remembers about a position. Keyed by position, so it counts in every set that contains it. */
export interface Progress {
  /** When a missed position may come up again. Means nothing once it's solved. */
  due: number
  /** Solved for good: it never comes up by itself again. */
  solved: boolean
  /** When it was first solved. Missing on positions solved before this was saved. */
  at?: number
  /** Has no clear answer, so it never comes up again. */
  unclear?: boolean
}

/** Midnight at the start of tomorrow, so a missed position is there in the morning. */
const tomorrow = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()

/** A miss comes back the next day until it's solved. Solved stays solved, whatever happens in a replay. */
export function review(old: Progress | undefined, outcome: Outcome, now: Date): Progress {
  if (outcome === 'skipped') return { due: now.getTime(), solved: false, ...old, unclear: true }
  if (old?.solved) return old
  return solvedIt(outcome) ? { due: now.getTime(), solved: true, at: now.getTime() } : { due: tomorrow(now), solved: false }
}
