/** Win-chance points a move may give away and still count as right. Habits are small errors, so they need a tighter bar. */
export const RIGHT = 5
export const HABIT_RIGHT = 3
/** Not right, but worth saying so. */
export const CLOSE = 10

export type Answer = 'right' | 'close' | 'wrong'

/** Judges a move by how much win chance it loses against the best one. */
export function accept(lost: number, habit = false): Answer {
  if (lost <= (habit ? HABIT_RIGHT : RIGHT)) return 'right'
  return lost <= CLOSE ? 'close' : 'wrong'
}

/** From here on a solved position really saves the game. */
export const RESCUED = 50
/** Below this, there is only something to save. */
export const LOST_CAUSE = 45
