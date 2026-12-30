import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { Chess } from 'chess.js'
import type { Side } from '../core/types.ts'
import { PIECE } from './pieces.ts'
import { PIECE_NAME } from '../core/words.ts'

export interface BoardArrow { from: string; to: string; color: string }
export const ARROW = { played: 'var(--bad)', better: 'var(--good)' }

interface Placed { id: number; code: string; square: string }

const FILES = 'abcdefgh'
const col = (sq: string) => FILES.indexOf(sq[0])
const row = (sq: string) => 8 - Number(sq[1])

function read(fen: string): { code: string; square: string }[] {
  const out: { code: string; square: string }[] = []
  fen.split(' ')[0].split('/').forEach((line, r) => {
    let c = 0
    for (const ch of line) {
      if (/\d/.test(ch)) { c += Number(ch); continue }
      out.push({ code: (ch === ch.toLowerCase() ? 'b' : 'w') + ch.toLowerCase(), square: FILES[c++] + (8 - r) })
    }
  })
  return out
}

/** Carries piece identities over from the last position, so a moved piece slides instead of jumping. */
function place(fen: string, before: Placed[]): Placed[] {
  let id = before.reduce((n, p) => Math.max(n, p.id), 0)
  const left = new Map(before.map((p) => [p.square, p]))
  const next: (Placed | null)[] = []
  const now = read(fen)
  for (const p of now) {
    const same = left.get(p.square)
    if (same?.code === p.code) { next.push(same); left.delete(p.square) } else next.push(null)
  }
  const far = (a: string, b: string) => Math.hypot(col(a) - col(b), row(a) - row(b))
  const slide = next.filter((p) => !p).length <= 6
  return now.map((p, i) => {
    if (next[i]) return next[i]
    const from = slide ? [...left.values()].filter((o) => o.code === p.code).sort((a, b) => far(a.square, p.square) - far(b.square, p.square))[0]
      // A pawn that just promoted.
      ?? [...left.values()].find((o) => o.code === p.code[0] + 'p' && /[18]/.test(p.square[1]) && far(o.square, p.square) < 1.5) : undefined
    if (from) left.delete(from.square)
    return { id: from?.id ?? ++id, ...p }
  })
}

/**
 * The board. Pass `onMove` to let the side to move be played, by dragging, by tapping two squares, or with the arrow keys and Enter.
 * `small` is a still picture without coordinates.
 */
export function Board({ fen, side, arrows = [], last, tone, hints = [], shake, burst, small, onMove }: {
  fen: string
  side: Side
  arrows?: BoardArrow[]
  /** The last move, highlighted. `tone` colors it as right or wrong. */
  last?: string | null
  tone?: 'good' | 'bad'
  hints?: string[]
  shake?: boolean
  /** Celebrates on this square. */
  burst?: string | null
  small?: boolean
  onMove?: (uci: string) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const [state, setState] = useState(() => ({ fen, pieces: place(fen, []) }))
  if (state.fen !== fen) setState({ fen, pieces: place(fen, state.pieces) })
  const pieces = state.fen === fen ? state.pieces : place(fen, state.pieces)

  const [picked, setPicked] = useState<{ square: string; fen: string } | null>(null)
  const [promotion, setPromotion] = useState<{ from: string; to: string; fen: string } | null>(null)
  const [drag, setDrag] = useState<{ square: string; x: number; y: number; moved: boolean; again: boolean } | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const from = onMove && picked?.fen === fen ? picked.square : null
  const promoting = onMove && promotion?.fen === fen ? promotion : null
  const legal = useMemo(() => (onMove ? new Chess(fen).moves({ verbose: true }) : []), [fen, onMove])
  const own = (sq: string) => legal.some((m) => m.from === sq)

  const flip = side === 'b'
  const spot = (sq: string) => (flip ? [7 - col(sq), 7 - row(sq)] : [col(sq), row(sq)])
  const at = (sq: string): CSSProperties => ({ left: `${spot(sq)[0] * 12.5}%`, top: `${spot(sq)[1] * 12.5}%` })

  const attempt = (a: string, b: string): boolean => {
    const move = legal.find((m) => m.from === a && m.to === b)
    if (!move || !onMove) return false
    setPicked(null)
    if (move.promotion) setPromotion({ from: a, to: b, fen })
    else onMove(a + b)
    return true
  }
  const pick = (sq: string) => {
    if (from && from !== sq && attempt(from, sq)) return
    setPicked(own(sq) && sq !== from ? { square: sq, fen } : null)
  }

  const locate = (e: PointerEvent) => {
    const r = root.current!.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * 8
    const y = ((e.clientY - r.top) / r.height) * 8
    const [c, l] = [Math.floor(x), Math.floor(y)]
    const square = c < 0 || l < 0 || c > 7 || l > 7 ? null : flip ? FILES[7 - c] + (l + 1) : FILES[c] + (8 - l)
    return { x, y, square }
  }
  const pointer = onMove && !promoting ? {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      const { x, y, square } = locate(e)
      if (e.button || !square) return
      setCursor(null)
      if (!own(square)) return pick(square)
      const again = from === square
      if (!again) setPicked({ square, fen })
      e.currentTarget.setPointerCapture(e.pointerId)
      setDrag({ square, x, y, moved: false, again })
    },
    onPointerMove(e: PointerEvent) {
      if (!drag) return
      const { x, y } = locate(e)
      if (drag.moved || Math.hypot(x - drag.x, y - drag.y) > 0.15) setDrag({ ...drag, x, y, moved: true })
    },
    onPointerUp(e: PointerEvent) {
      if (!drag) return
      const { square } = locate(e)
      if (drag.moved) { if (square && square !== drag.square) attempt(drag.square, square) } else if (drag.again) setPicked(null)
      setDrag(null)
    },
    onPointerCancel: () => setDrag(null),
  } : {}

  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (step) {
      const [c, l] = cursor ? spot(cursor) : [step[0] > 0 ? 3 : 4, step[1] > 0 ? 3 : 4]
      const [x, y] = [Math.max(0, Math.min(7, c + step[0])), Math.max(0, Math.min(7, l + step[1]))]
      setCursor(flip ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y))
    } else if ((e.key === 'Enter' || e.key === ' ') && cursor) pick(cursor)
    else if (e.key === 'Escape') setPicked(null)
    else return
    e.preventDefault()
  }

  const targets = from ? legal.filter((m) => m.from === from) : []
  const under = cursor && pieces.find((p) => p.square === cursor)
  const files = flip ? [...FILES].reverse() : [...FILES]
  const ranks = flip ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1]

  const board = (
    <div ref={root} className="board" data-shake={shake || undefined} data-live={onMove ? true : undefined}
      role={small ? undefined : 'group'} aria-hidden={small || undefined}
      aria-label={small ? undefined : `Chess board, seen from ${flip ? 'Black' : 'White'}'s side${onMove ? '. Use the arrow keys and Enter to move.' : ''}`}
      tabIndex={onMove ? 0 : undefined} onKeyDown={onMove ? onKeyDown : undefined} onBlur={() => setCursor(null)} {...pointer}>
      {last && [last.slice(0, 2), last.slice(2, 4)].map((sq) => <i key={sq} className="mark" data-tone={tone ?? 'last'} style={at(sq)} />)}
      {from && <i className="mark" data-tone="picked" style={at(from)} />}
      {hints.map((sq) => <i key={sq} className="mark" data-tone="hint" style={at(sq)} />)}
      {pieces.map((p) => {
        const held = drag?.moved && drag.square === p.square
        const [x, y] = held ? [drag.x - 0.5, drag.y - 0.5] : spot(p.square)
        return <i key={p.id} className="piece" data-own={own(p.square) || undefined} data-held={held || undefined} data-top={last?.slice(2, 4) === p.square || undefined}
          style={{ transform: `translate(${x * 100}%, ${y * 100}%)${held ? ' scale(1.25)' : ''}`, backgroundImage: PIECE[p.code] }} />
      })}
      {targets.map((m) => <i key={m.to + (m.promotion ?? '')} className={m.captured ? 'take' : 'dot'} style={at(m.to)} />)}
      {cursor && <i className="mark" data-tone="cursor" style={at(cursor)} />}
      {arrows.length > 0 && <svg className="arrows" viewBox="0 0 8 8" aria-hidden="true">{arrows.map((a) => <path key={a.from + a.to + a.color} d={arrowPath(spot(a.from), spot(a.to))} style={{ fill: a.color }} />)}</svg>}
      {burst && <span className="burst" style={at(burst)} aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ '--turn': `${i * 36}deg` } as CSSProperties} />)}</span>}
      {onMove && <span className="sr" aria-live="polite">{cursor && `${cursor}, ${under ? `${under.code[0] === 'w' ? 'white' : 'black'} ${PIECE_NAME[under.code[1]]}` : 'empty'}`}</span>}
      {promoting && (
        <div className="promotion" role="dialog" aria-label="Promote to">
          {(['q', 'r', 'b', 'n'] as const).map((p) => (
            <button key={p} autoFocus={p === 'q'} aria-label={PIECE_NAME[p]} style={{ backgroundImage: PIECE[(fen.split(' ')[1]) + p] }}
              onClick={() => { setPromotion(null); onMove?.(promoting.from + promoting.to + p) }} />
          ))}
        </div>
      )}
    </div>
  )
  if (small) return board
  return (
    <div className="board-frame">
      <div className="ranks" aria-hidden="true">{ranks.map((r) => <span key={r}>{r}</span>)}</div>
      {board}
      <div className="files" aria-hidden="true">{files.map((f) => <span key={f}>{f}</span>)}</div>
    </div>
  )
}

/** A straight arrow between square centers, as one outline so it stays even when see-through. */
function arrowPath([x1, y1]: number[], [x2, y2]: number[]): string {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len]
  const p = (along: number, off: number) => `${(x1 + 0.5 + ux * along - uy * off).toFixed(3)} ${(y1 + 0.5 + uy * along + ux * off).toFixed(3)}`
  const [start, tip, neck] = [0.3, len - 0.08, len - 0.5]
  return `M${p(start, 0.09)}L${p(neck, 0.09)}L${p(neck, 0.25)}L${p(tip, 0)}L${p(neck, -0.25)}L${p(neck, -0.09)}L${p(start, -0.09)}Z`
}
