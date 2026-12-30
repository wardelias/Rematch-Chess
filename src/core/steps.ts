/** Where a position stands while it's being solved. */
export type Step =
  | { at: 'intro' | 'ask' | 'unclear' }
  | { at: 'checking'; uci: string }
  /** `reply` is the opponent's answer, already on the board. */
  | { at: 'wrong'; uci: string; reply: string | null; chance: number; close: boolean }
  | { at: 'right'; uci: string; chance: number; shown: boolean }
  /** Walks through the real game's move, the reply and the better move. Plays on by itself up to `until`. */
  | { at: 'recap'; uci: string; frame: number; until: number }

/**
 * The step that follows by itself, or null when the player decides.
 * The opponent's last move plays alone, and so does a look back once it's opened. A win stays on the board.
 */
export function autoStep(step: Step): Step | null {
  if (step.at === 'intro') return { at: 'ask' }
  if (step.at === 'recap' && step.frame < step.until) return { ...step, frame: step.frame + 1 }
  return null
}
