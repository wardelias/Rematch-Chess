import { useMemo, useState, type CSSProperties } from 'react'
import { Chess, type Square } from 'chess.js'
import { Chessboard } from 'react-chessboard'
import type { Side } from '../core/types.ts'

export interface BoardArrow { from: string; to: string; color: string }

const LIGHT = { backgroundColor: '#e8edf4' }
const DARK = { backgroundColor: '#8da0be' }
const LAST: CSSProperties = { boxShadow: 'inset 0 0 0 100px rgb(255 205 60 / 45%)' }
const PICKED: CSSProperties = { boxShadow: 'inset 0 0 0 100px rgb(31 102 214 / 45%)' }
const DOT: CSSProperties = { backgroundImage: 'radial-gradient(circle, rgb(17 21 28 / 35%) 22%, transparent 23%)' }
const TAKE: CSSProperties = { backgroundImage: 'radial-gradient(circle, transparent 58%, rgb(17 21 28 / 35%) 59%)' }

/** The board. Pass `onMove` to let the side to move be played, by dragging or by tapping two squares. */
export function Board({ fen, side, arrows = [], last, hint, onMove }: {
  fen: string
  side: Side
  arrows?: BoardArrow[]
  last?: string | null
  hint?: string | null
  onMove?: (uci: string) => void
}) {
  const [picked, setPicked] = useState<{ square: string; fen: string } | null>(null)
  const [promotion, setPromotion] = useState<{ from: string; to: string; fen: string } | null>(null)
  const from = picked?.fen === fen ? picked.square : null
  const promoting = promotion?.fen === fen ? promotion : null
  const legal = useMemo(() => (onMove ? new Chess(fen).moves({ verbose: true }) : []), [fen, onMove])

  const attempt = (a: string, b: string): boolean => {
    const move = legal.find((m) => m.from === a && m.to === b)
    if (!move || !onMove) return false
    setPicked(null)
    if (move.promotion) { setPromotion({ from: a, to: b, fen }); return false }
    onMove(a + b)
    return true
  }

  const styles: Record<string, CSSProperties> = {}
  if (last) for (const sq of [last.slice(0, 2), last.slice(2, 4)]) styles[sq] = LAST
  if (hint) styles[hint] = PICKED
  if (from) {
    styles[from] = PICKED
    for (const m of legal) if (m.from === from) styles[m.to] = m.captured ? TAKE : DOT
  }

  return (
    <div className="board">
      <Chessboard options={{
        position: fen,
        boardOrientation: side === 'w' ? 'white' : 'black',
        lightSquareStyle: LIGHT,
        darkSquareStyle: DARK,
        lightSquareNotationStyle: { color: '#5b6b86' },
        darkSquareNotationStyle: { color: '#f3f6fa' },
        squareStyles: styles,
        arrows: arrows.map((a) => ({ startSquare: a.from, endSquare: a.to, color: a.color })),
        allowDrawingArrows: false,
        allowDragging: Boolean(onMove),
        canDragPiece: ({ square }) => legal.some((m) => m.from === square),
        animationDurationInMs: 180,
        onPieceDrop: ({ sourceSquare, targetSquare }) => (targetSquare ? attempt(sourceSquare, targetSquare) : false),
        onSquareClick: ({ square }) => {
          if (!onMove) return
          if (from && attempt(from, square)) return
          setPicked(legal.some((m) => m.from === (square as Square)) && square !== from ? { square, fen } : null)
        },
      }} />
      {promoting && (
        <div className="promotion" role="dialog" aria-label="Promote to">
          {(['q', 'r', 'b', 'n'] as const).map((p) => (
            <button key={p} autoFocus={p === 'q'} onClick={() => { setPromotion(null); onMove?.(promoting.from + promoting.to + p) }}>
              {{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[p]}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export const ARROW = { played: '#cf2e2e', better: '#1f66d6' }
