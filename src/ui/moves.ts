import { Chess, type Move } from 'chess.js'
import { accept, type Answer } from '../core/accept.ts'
import { MATE, winChance } from '../core/score.ts'
import type { Puzzle } from '../core/training.ts'
import type { Evaluation, UciEngine } from '../core/uci.ts'
import type { BoardArrow } from './Board.tsx'
import { PIECE_NAME } from '../core/words.ts'

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** The player asked their device for less motion. */
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export const toArrow = (uci: string, color: string): BoardArrow => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), color })

export interface Played { fen: string; uci: string; move: Move }

/** Plays a move given as `g1f3` or `Nf3`. */
export function playOn(fen: string, move: string): Played | null {
  const c = new Chess(fen)
  try {
    const m = c.move(/^[a-h][1-8][a-h][1-8]/.test(move) ? { from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] } : move)
    return { fen: c.fen(), uci: m.from + m.to + (m.promotion ?? ''), move: m }
  } catch {
    return null
  }
}

/** Finished games have no engine line. */
export function finished(fen: string): Evaluation | null {
  const c = new Chess(fen)
  if (c.isCheckmate()) return { score: c.turn() === 'w' ? -MATE : MATE, pv: [], depth: 0 }
  return c.isDraw() ? { score: 0, pv: [], depth: 0 } : null
}

/** "You took the knight with the queen", "They castled kingside". */
export function told(m: Move, who: 'You' | 'They' = 'You'): string {
  const end = m.san.endsWith('#') ? ', checkmate' : m.san.endsWith('+') ? ' with check' : ''
  if (m.isKingsideCastle()) return `${who} castled kingside${end}`
  if (m.isQueensideCastle()) return `${who} castled queenside${end}`
  const piece = PIECE_NAME[m.piece]
  const act = m.captured ? `took the ${PIECE_NAME[m.captured]} with the ${piece}` : `moved the ${piece} to ${m.to}`
  return `${who} ${act}${m.promotion ? `, making a ${PIECE_NAME[m.promotion]}` : ''}${end}`
}

export const LIMIT = { depth: 16, nodes: 1_500_000 }

export interface Judged { answer: Answer; chance: number; reply: string | null }

/** Judges tries in one position, looking deeper than the first analysis did. */
export function makeJudge({ mistake: m, habit }: Puzzle, getEngine: () => Promise<UciEngine>) {
  const chanceOf = (e: Evaluation) => (m.side === 'w' ? winChance(e.score) : 100 - winChance(e.score))
  let base: Promise<Evaluation> | null = null
  const top = () => (base ??= getEngine().then((e) => e.evaluate(m.fen, LIMIT)))
  const look = async (fen: string) => finished(fen) ?? (await getEngine()).evaluate(fen, LIMIT)
  return {
    top,
    /** Win chance the original move lost, at this deeper look. */
    cost: async () => chanceOf(await top()) - chanceOf(await look(playOn(m.fen, m.uci)!.fen)),
    async judge(uci: string): Promise<Judged> {
      // The move from the real game is the one to get rid of, whatever it cost.
      if (uci === m.uci) return { answer: 'wrong', chance: m.after, reply: m.punish[0] ?? null }
      const best = chanceOf(await top())
      const result = await look(playOn(m.fen, uci)!.fen)
      const answer = accept(best - chanceOf(result), Boolean(habit))
      return { answer, chance: chanceOf(result), reply: answer === 'wrong' ? result.pv[0] ?? null : null }
    },
  }
}
