import { useMemo, useState } from 'react'
import { Link } from 'wouter'
import { openingScores } from '../core/history.ts'
import { openingSet, openingTrouble } from '../core/trouble.ts'
import { ARROW, Board } from './Board.tsx'
import { opponentName, plural, shortDate } from './format.ts'
import { useLine } from './hooks.ts'
import { playOn, toArrow, told } from './moves.ts'
import { usePlayer } from './player.tsx'
import { Rook } from './Rook.tsx'
import { betterWords } from './Review.tsx'
import { Mute } from './Train.tsx'

/** Where one opening goes wrong, on the board. */
export default function Opening({ set }: { set: string }) {
  const { games, coach, timeClass } = usePlayer()
  const row = useMemo(() => openingScores(coach?.history ?? [], timeClass).find((o) => openingSet(o) === set), [coach, timeClass, set])
  const spots = useMemo(() => (row ? openingTrouble(row, coach?.habits ?? [], games ?? []) : []), [row, coach, games])
  const [index, setIndex] = useState(0)
  const { view, tone, start, stop } = useLine()
  if (!coach) return <p className="quiet">Loading your openings…</p>
  if (!row) return <p className="quiet">There aren't enough recent games with this opening. <Link href="/">Back to Coach</Link></p>
  const spot = spots[Math.min(index, spots.length - 1)]
  if (!spot) {
    return (
      <div className="message"><Rook mood="win" /><h1>{row.name}</h1><p>You score {row.score}% over {row.games} games, and no early mistake stands out.</p>
        <div className="acts"><Link href="/" className="button primary">Back to Coach</Link></div></div>
    )
  }
  const { mistake: m, habit, game } = spot
  const [title, text] = view
    ? [view.step ? `${told(view.step.move, view.step.move.color === m.side ? 'You' : 'They')}.` : tone === 'better' ? 'The better line.' : 'What happens now.', `Move ${view.index} of ${view.total}.`]
    : [`${told(playOn(m.fen, m.uci)!.move)}.`, `${m.note} ${betterWords(m)}`]
  return (
    <div className="train">
      <header className="train-head"><h1>{row.name}</h1><Mute /></header>
      <div className="play">
        <div className="play-board">
          <p className="tally">As {row.side === 'w' ? 'White' : 'Black'}: <b>{row.score}%</b> over {row.games} games</p>
          <Board side={m.side} fen={view?.fen ?? m.fen} last={view?.last} tone={view ? (tone === 'better' ? 'good' : 'bad') : undefined}
            arrows={view?.arrows ?? [toArrow(m.uci, ARROW.played), toArrow(m.bestUci, ARROW.better)]} />
        </div>
        <div className="panel">
          <p className="context">{habit ? `You've done this ${habit.times} of ${habit.visits} times.` : `Move ${Math.ceil(m.ply / 2)} against ${opponentName(game!)}, ${shortDate(game!.endTime)}${spot.times > 1 ? `, and in ${plural(spot.times - 1, 'other game')}` : ''}.`}</p>
          <div className="say"><Rook mood={view && tone === 'better' ? 'win' : 'ok'} /><div className="bubble" aria-live="polite"><h2>{title}</h2><p>{text}</p></div></div>
          <div className="acts">
            <button onClick={() => (view && !view.done ? stop() : start(m.fen, m.better, 'better'))}>{view && !view.done ? 'Stop' : 'Play the better line'}</button>
            <Link href={`/train/${set}`} className="button primary">Drill it</Link>
          </div>
          {spots.length > 1 && (
            <ul className="replays spots">
              {spots.map((s, i) => (
                <li key={s.key}><button aria-pressed={s === spot} onClick={() => { stop(); setIndex(i) }} aria-label={`Trouble spot ${i + 1}: move ${Math.ceil(s.mistake.ply / 2)}`}>
                  <Board small fen={s.mistake.fen} side={s.mistake.side} arrows={[toArrow(s.mistake.uci, ARROW.played)]} /><span>Move {Math.ceil(s.mistake.ply / 2)}</span>
                </button></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
