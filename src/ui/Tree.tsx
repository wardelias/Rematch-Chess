import { useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import type { Habit } from '../core/habits.ts'
import type { PastGame } from '../core/history.ts'
import { LINE_PLIES } from '../core/history.ts'
import { nextMoves, sharedMoves, startingWith, type LineMove, type MoveStats } from '../core/lines.ts'
import { EARLY_SIGN } from '../core/report.ts'
import { positionKey } from '../core/training.ts'
import type { Side } from '../core/types.ts'
import { ARROW, Board } from './Board.tsx'
import { COLOR, moveNumber, percent, plural } from './format.ts'
import { playOn, toArrow } from './moves.ts'
import { play } from './sound.ts'
import { Results } from './Openings.tsx'

const SHOWN = 5

/** The player's games in one opening as a tree of moves, one position at a time. */
export function Tree({ side, games, habits, line }: { side: Side; games: PastGame[]; habits: Habit[]; line?: LineMove[] }) {
  const wrong = useMemo(() => new Map(habits.map((h) => [h.id, h.mistake])), [habits])
  // Opens where the games part ways, or at the first repeated mistake if that comes sooner.
  const start = useMemo(() => {
    const shared = sharedMoves(games)
    const c = new Chess()
    const slip = shared.findIndex((san) => { const key = positionKey(c.fen()); const m = c.move(san); return wrong.has(`${key}|${m.from}${m.to}`) })
    return slip < 0 ? shared : shared.slice(0, slip)
  }, [games, wrong])
  const [path, setPath] = useState<string[] | null>(null)
  const [all, setAll] = useState(false)
  const [note, setNote] = useState('')
  const at = path ?? start
  const { fen, last, crumbs } = useMemo(() => {
    const c = new Chess()
    const crumbs = at.map((san) => c.move(san).san)
    const m = c.history({ verbose: true }).at(-1)
    return { fen: c.fen(), last: m ? m.from + m.to : null, crumbs }
  }, [at])
  const here = useMemo(() => startingWith(games, at), [games, at])
  const yours = fen.split(' ')[1] === side
  const moves = useMemo(() => nextMoves(here, at.length).map((m) => {
    const uci = playOn(fen, m.san)!.uci
    return { ...m, uci, mistake: yours ? wrong.get(`${positionKey(fen)}|${uci}`) : undefined }
  }), [here, at, fen, yours, wrong])
  const total = moves.reduce((n, m) => n + m.games, 0)
  const inLine = line && at.every((san, i) => line[i]?.san === san) ? line[at.length]?.san : undefined

  const go = (next: string[]) => { setPath(next); setAll(false); setNote(''); play('move') }
  const onMove = (uci: string) => {
    const known = moves.find((m) => m.uci === uci)
    if (known) go([...at, known.san])
    else setNote(`${playOn(fen, uci)!.move.san} hasn't come up here in your games.`)
  }
  return (
    <section>
      <h2>Your move tree</h2>
      <p className="lead">Every move played here in the last 12 months, and how often you won after it. Tap one to follow it.</p>
      <div className="play" data-inline>
        <div className="play-board">
          <Board fen={fen} side={side} last={last} arrows={moves.slice(0, 3).map((m) => toArrow(m.uci, m.mistake ? ARROW.played : 'var(--sun)'))} onMove={moves.length ? onMove : undefined} />
        </div>
        <div className="panel tree">
          <p className="path">
            <button className="chip" aria-label="Back to the start position" aria-current={!at.length || undefined} onClick={() => go([])}>Start</button>
            {crumbs.map((san, i) => (
              <button key={i} className="chip" aria-current={i === crumbs.length - 1 || undefined} onClick={() => go(at.slice(0, i + 1))}>{i % 2 === 0 && <span>{moveNumber(i + 1)}</span>}{san}</button>
            ))}
          </p>
          <div className="tree-head" aria-live="polite">
            <h3>{!moves.length ? 'The end of this path' : yours ? 'You played' : 'They played'}</h3>
            <p>{plural(here.length, 'game')} got here.</p>
          </div>
          {moves.length > 0 ? (
            <ul className="tree-moves">
              {(all ? moves : moves.slice(0, SHOWN)).map((m) => <li key={m.san}><TreeMove move={m} total={total} cost={m.mistake && m.mistake.before - m.mistake.after} better={m.mistake?.bestSan} line={m.san === inLine} onClick={() => go([...at, m.san])} /></li>)}
            </ul>
          ) : <p className="basis">{at.length >= LINE_PLIES ? 'Rematch follows each game for 15 moves.' : `${here.length === 1 ? 'This game' : 'These games'} ended here.`}</p>}
          {moves.length > SHOWN && !all && <button className="text" onClick={() => setAll(true)}>Show {plural(moves.length - SHOWN, 'more move')}</button>}
          {note && <p className="basis" role="status">{note}</p>}
          <div className="acts">
            <button disabled={!at.length} onClick={() => go(at.slice(0, -1))}>Back one move</button>
            {here.length === 1 && here[0].url && <a className="button" href={here[0].url} target="_blank" rel="noreferrer">See this game</a>}
          </div>
          <p className="basis">You're {COLOR[side]}. Percentages are games you won.</p>
        </div>
      </div>
    </section>
  )
}

function TreeMove({ move: m, total, cost, better, line, onClick }: { move: MoveStats; total: number; cost?: number; better?: string; line: boolean; onClick(): void }) {
  return (
    <button className="tree-move" onClick={onClick}>
      <b>{m.san}</b>
      <span className="tree-count">{m.games} of {total}{m.games < EARLY_SIGN && <em className="early">early sign</em>}{line && <em className="early" data-line>your line</em>}</span>
      <strong>{percent((100 * m.win) / m.games)}<span className="sr"> won</span></strong>
      <Results row={m} />
      {better && <span className="tree-slip">Repeated mistake: costs {Math.round(cost!)} points of win chance. {better} is better.</span>}
    </button>
  )
}
