import type { GameSummary, Mistake } from './types.ts'
import type { Habit } from './habits.ts'
import { MISTAKE } from './analyze.ts'

/** Win chance that feels like winning, and like losing. */
const WINNING = 65
const LOSING = 30

const drop = (m: Mistake) => m.before - m.after
const moveNo = (m: Mistake) => Math.ceil(m.ply / 2)

/** The move to show for a game: what decided a loss, otherwise the player's biggest slip. */
export function turningPoint(g: GameSummary): Mistake | null {
  const deciding = g.loss?.ply ? g.errors.find((m) => m.ply === g.loss!.ply) : null
  return deciding ?? g.errors.reduce<Mistake | null>((top, m) => (!top || drop(m) > drop(top) ? m : top), null)
}

export const SLOW_LOSS = 'No big blunders. Small mistakes added up.'

/** One line on how the game went. */
export function gameStory(g: GameSummary): string {
  const turn = turningPoint(g)
  const low = g.errors.find((m) => m.after < LOSING)
  const moves = Math.ceil(g.plies / 2)
  if (g.result === 'loss') {
    if (g.loss?.what === 'none') return g.ending === 'timeout' ? 'Out of time in a playable position' : 'Still playable when it ended'
    if (!g.you_.blunders || !turn) return SLOW_LOSS
    if (turn.before >= WINNING) return `Winning until move ${moveNo(turn)}`
    if (g.loss?.heldWin) return `Had it won, lost it by move ${moveNo(turn)}`
    return turn.before >= 45 ? `Level until move ${moveNo(turn)}` : `Hanging on until move ${moveNo(turn)}`
  }
  if (g.result === 'win') {
    if (low) return `In trouble on move ${moveNo(low)}, still won`
    if (g.errors.some((m) => drop(m) >= MISTAKE)) return `Won in ${moves} moves`
    return `Clean win in ${moves} moves`
  }
  if (g.you_.heldWin) return 'Had it won, let it slip to a draw'
  return low ? `Saved a draw after move ${moveNo(low)}` : `Drawn after ${moves} moves`
}

/** The headline for a move the player keeps repeating. */
export function habitHeadline({ free, times, mistake }: Habit): string {
  if (free) return `You've passed up a free ${free} ${times} times`
  if (mistake.kind === 'hung') return `You've left the same piece hanging ${times} times`
  if (mistake.kind === 'allowed-tactic') return `You've walked into the same trap ${times} times`
  if (mistake.kind === 'missed-tactic') return `You've missed the same shot ${times} times`
  return `You've made the same slip ${times} times`
}
