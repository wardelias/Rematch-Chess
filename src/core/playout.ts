import { RESCUED } from './accept.ts'

/** After a solved position: this many of your own moves against the engine. */
export const PLAY_OUT = 5
/** Win-chance points you may lose along the way. */
export const SLIP = 10

/** Only a position that's worth holding on to can be played out. */
export const canPlayOut = (chance: number) => chance >= RESCUED

/** The win chance to stay above. */
export const floorFrom = (start: number) => Math.round(start) - SLIP

/** What a move played along the way comes to. `over` means the game ended with it. */
export function judgePlay(start: number, chance: number, movesLeft: number, over = false): 'slipped' | 'kept' | 'on' {
  if (Math.round(chance) < floorFrom(start)) return 'slipped'
  return over || movesLeft <= 1 ? 'kept' : 'on'
}
