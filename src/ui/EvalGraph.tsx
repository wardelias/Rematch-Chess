import { useRef, useState, type PointerEvent } from 'react'
import type { Mistake, Side } from '../core/types.ts'
import { formatScore, winChance } from '../core/score.ts'
import { moveNumber, severity } from './format.ts'

const W = 600
const H = 120

/** Your win chance over the game. Drag or click to move through it. */
export function EvalGraph({ scores, sans, side, ply, errors, onSeek }: {
  scores: number[]; sans: string[]; side: Side; ply: number; errors: Mistake[]; onSeek(ply: number): void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const n = Math.max(1, scores.length - 1)
  const chance = (i: number) => (side === 'w' ? winChance(scores[i]) : 100 - winChance(scores[i]))
  const x = (i: number) => (i / n) * W
  const y = (i: number) => H - (chance(i) / 100) * H
  const line = scores.map((_, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(i).toFixed(1)}`).join('')
  const at = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    return Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * n)
  }
  const shown = hover ?? ply
  const blunders = errors.filter((e) => severity(e) === 'blunder')
  return (
    <figure className="graph">
      <figcaption>
        <span>Your win chance</span>
        <span className="graph-read">{shown ? `${moveNumber(shown)} ${sans[shown - 1]}` : 'Start'}: {Math.round(chance(shown))}% <span className="quiet">({formatScore(scores[shown])})</span></span>
      </figcaption>
      <div ref={box} className="graph-plot"
        onPointerMove={(e) => { setHover(at(e)); if (e.buttons) onSeek(at(e)) }}
        onPointerDown={(e) => onSeek(at(e))}
        onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="graph-even" />
          <path d={`${line}L${W},${H}L0,${H}Z`} className="graph-area" />
          <path d={line} className="graph-line" />
        </svg>
        <span className="graph-cursor" style={{ left: `${(shown / n) * 100}%` }} />
        {blunders.map((e) => (
          <span key={e.ply} className="graph-dot" style={{ left: `${(e.ply / n) * 100}%`, top: `${100 - chance(e.ply)}%` }} />
        ))}
      </div>
      {blunders.length > 0 && <p className="basis graph-key"><span className="graph-dot" /> Your blunders</p>}
    </figure>
  )
}
