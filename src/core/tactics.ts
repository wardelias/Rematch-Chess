import { Chess, type Move, type Square } from 'chess.js'
import type { MistakeKind, Side } from './types.ts'
import { isMate, mateIn } from './score.ts'

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }

/** Material that counts as "winning something": more than a pawn. */
const WINS_MATERIAL = 2

export const other = (s: Side): Side => (s === 'w' ? 'b' : 'w')

export function material(chess: Chess, side: Side): number {
  let total = 0
  for (const row of chess.board()) for (const p of row) if (p) total += p.color === side ? VALUE[p.type] : -VALUE[p.type]
  return total
}

/** Best the side to move can net by capturing on `square`, assuming both sides trade sensibly. */
export function exchange(chess: Chess, square: Square): number {
  const captures = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured)
  if (!captures.length) return 0
  const move = captures.reduce((a, b) => (VALUE[b.piece] < VALUE[a.piece] ? b : a))
  chess.move(move)
  const net = VALUE[move.captured!] - exchange(chess, square)
  chess.undo()
  return Math.max(0, net)
}

/** The piece a move takes without anything being able to take back. */
export function freePiece(fen: string, uci: string): string | null {
  const c = new Chess(fen)
  const m = playUci(c, uci)
  return m?.captured && exchange(c, m.to) === 0 ? NAME[m.captured] : null
}

export function playUci(chess: Chess, uci: string): Move | null {
  try {
    return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  } catch {
    return null
  }
}

/** Plays an engine line from `fen` and returns it as SAN. */
export function toSan(fen: string, line: string[], max = 8): string[] {
  const chess = new Chess(fen)
  const out: string[] = []
  for (const uci of line.slice(0, max)) {
    const m = playUci(chess, uci)
    if (!m) break
    out.push(m.san)
  }
  return out
}

interface Swing {
  /** Material the side to move at the start of the line comes out ahead by. */
  gain: number
  /** The most valuable piece that side takes along the way. */
  prize: string | null
}

/** Follows an engine line a few moves and settles any capture still pending at the end. */
export function materialSwing(fen: string, line: string[], maxPlies = 6): Swing {
  const chess = new Chess(fen)
  const side = chess.turn()
  const start = material(chess, side)
  let prize: string | null = null
  let last: Move | null = null
  for (const uci of line.slice(0, maxPlies)) {
    const m = playUci(chess, uci)
    if (!m) break
    if (m.color === side && m.captured && (!prize || VALUE[m.captured] > VALUE[prize])) prize = m.captured
    last = m
  }
  let gain = material(chess, side) - start
  if (last?.captured) gain += (chess.turn() === side ? 1 : -1) * exchange(chess, last.to)
  return { gain, prize }
}

/** Two or more worthwhile targets hit at once by the piece that just moved. */
function forkTargets(chess: Chess, move: Move): string[] {
  const targets: { type: string; value: number }[] = []
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.color === move.color || p.type === 'p') continue
      if (!chess.attackers(p.square, move.color).includes(move.to)) continue
      const loose = chess.attackers(p.square, p.color).length === 0
      if (p.type === 'k' || VALUE[p.type] > VALUE[move.piece] || loose) {
        targets.push({ type: p.type, value: p.type === 'k' ? 99 : VALUE[p.type] })
      }
    }
  }
  return targets.sort((a, b) => b.value - a.value).map((t) => NAME[t.type])
}

function describeTactic(fen: string, line: string[], prize: string | null): string {
  const chess = new Chess(fen)
  const first = playUci(chess, line[0])
  if (!first) return 'wins material'
  const targets = forkTargets(chess, first)
  if (targets.length >= 2) {
    const [a, b] = targets
    return a === b ? `forks two ${a}s` : `forks the ${a} and ${b}`
  }
  return prize && prize !== 'p' ? `wins ${prize === 'q' ? 'the' : 'a'} ${NAME[prize]}` : 'wins material'
}

export interface Explained {
  kind: MistakeKind
  note: string
}

/**
 * Says what kind of mistake a move was, from the position before it, the engine's best line there
 * and the engine's best reply afterwards. Scores are White's view.
 */
export function explainMistake(input: {
  fen: string
  uci: string
  bestLine: string[]
  reply: string[]
  scoreBefore: number
  scoreAfter: number
}): Explained {
  const { fen, uci, bestLine, reply, scoreBefore, scoreAfter } = input
  const chess = new Chess(fen)
  const side = chess.turn()
  const sign = side === 'w' ? 1 : -1
  const move = playUci(chess, uci)
  if (!move) throw new Error(`Illegal move ${uci} in ${fen}`)
  const banked = move.captured ? VALUE[move.captured] : 0
  const after = chess.fen()

  // 1. A forced mate the move allowed.
  if (isMate(scoreAfter) && scoreAfter * sign < 0 && !(isMate(scoreBefore) && scoreBefore * sign < 0)) {
    const n = mateIn(scoreAfter)
    return { kind: 'allowed-tactic', note: n <= 1 ? 'This allows checkmate next move.' : `This allows a forced checkmate in ${n}.` }
  }

  // 2. A piece that can simply be taken.
  if (reply.length) {
    const c = new Chess(after)
    const first = playUci(c, reply[0])
    if (first?.captured) {
      const net = VALUE[first.captured] - exchange(c, first.to) - banked
      if (net >= WINS_MATERIAL) {
        const moved = first.to === move.to
        const free = c.attackers(first.to, side).length === 0
        return {
          kind: 'hung',
          note: `${moved ? 'This puts' : 'This leaves'} your ${NAME[first.captured]} where ${first.san} ${free ? 'takes it for free' : 'wins material'}.`,
        }
      }
    }
    // 3. A short combination for the opponent.
    const swing = materialSwing(after, reply)
    if (swing.gain - banked >= WINS_MATERIAL) {
      const san = toSan(after, reply, 1)[0]
      return { kind: 'allowed-tactic', note: `This allows ${san}, which ${describeTactic(after, reply, swing.prize)}.` }
    }
  }

  // 4. A chance of their own that went begging.
  const bestSan = toSan(fen, bestLine, 1)[0]
  if (isMate(scoreBefore) && scoreBefore * sign > 0 && !(isMate(scoreAfter) && scoreAfter * sign > 0)) {
    const n = mateIn(scoreBefore)
    return { kind: 'missed-tactic', note: n <= 1 ? `${bestSan} was checkmate.` : `${bestSan} forced checkmate in ${n}.` }
  }
  const chance = materialSwing(fen, bestLine)
  if (chance.gain - banked >= WINS_MATERIAL) {
    return { kind: 'missed-tactic', note: `You missed ${bestSan}, which ${describeTactic(fen, bestLine, chance.prize)}.` }
  }
  return { kind: 'positional', note: bestSan ? `No piece is lost at once, but ${bestSan} keeps a much better position.` : 'This gives up a much better position.' }
}
