import type { Move } from 'chess.js'
import type { Mistake } from '../core/types.ts'

export const PIECE_NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }

/** A move in plain words: "rook to f7", "queen takes the knight". */
export function moveWords(m: Move): string {
  const end = m.san.endsWith('#') ? ', checkmate' : m.san.endsWith('+') ? ' with check' : ''
  if (m.isKingsideCastle()) return `castle kingside${end}`
  if (m.isQueensideCastle()) return `castle queenside${end}`
  const act = m.captured ? `takes the ${PIECE_NAME[m.captured]}` : `to ${m.to}`
  return `${PIECE_NAME[m.piece]} ${act}${m.promotion ? `, making a ${PIECE_NAME[m.promotion]}` : ''}${end}`
}

/** What the opponent's reply does to you. */
export function replyWords(m: Move): string {
  if (m.san.endsWith('#')) return 'That\'s checkmate.'
  if (m.captured) return `They take your ${PIECE_NAME[m.captured]}${m.san.endsWith('+') ? ' with check' : ''}.`
  if (m.isKingsideCastle() || m.isQueensideCastle()) return 'They castle.'
  return `They play ${moveWords(m)}.`
}

/** A nudge towards the kind of answer, without giving it away. */
export const TEASE: Record<Mistake['kind'], string> = {
  hung: 'You left a piece hanging here',
  'allowed-tactic': 'You walked into a trap here',
  'missed-tactic': 'You missed a big chance here',
  positional: 'Your position slipped here',
}

export const capital = (s: string) => s[0].toUpperCase() + s.slice(1)
