import { useEffect, useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import { Link } from 'wouter'
import { gameStory, turningPoint } from '../core/story.ts'
import { positionKey } from '../core/training.ts'
import type { GameSummary } from '../core/types.ts'
import { ARROW, Board } from './Board.tsx'
import { opponentName, shortDate } from './format.ts'
import { useTraining, type Training } from './hooks.ts'
import { toArrow } from './moves.ts'
import { usePlayer } from './player.tsx'

const FILTERS = [{ key: 'all', label: 'All' }, { key: 'loss', label: 'Losses' }, { key: 'win', label: 'Wins' }, { key: 'draw', label: 'Draws' }] as const
const PAGE = 24

export function Games() {
  const { id, games } = usePlayer()
  const training = useTraining(id)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all')
  const [shown, setShown] = useState(PAGE)
  const list = useMemo(() => (games ?? []).filter((g) => filter === 'all' || g.result === filter), [games, filter])
  return (
    <>
      <h1>The moment it turned</h1>
      <p className="lead">Tap a game to replay its turning point.</p>
      <div className="filters" role="group" aria-label="Show">
        {FILTERS.map((f) => <button key={f.key} aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setShown(PAGE) }}>{f.label}</button>)}
      </div>
      {list.length === 0 ? <p className="quiet">No games to show here yet.</p> : (
        <ul className="cards">{list.slice(0, shown).map((g) => <li key={g.id}><GameCard game={g} training={training} /></li>)}</ul>
      )}
      {list.length > shown && <button className="wide" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</button>}
    </>
  )
}

const RESULT = { win: 'Win', loss: 'Loss', draw: 'Draw' }

export function GameCard({ game: g, training }: { game: GameSummary; training: Training | null }) {
  const turn = turningPoint(g)
  const rescued = g.result === 'loss' && turn && training?.progress.get(positionKey(turn.fen))?.solved
  return (
    <Link href={`/game/${g.id}${turn ? `/${turn.ply}` : ''}`} className="card">
      {turn ? <Board small fen={turn.fen} side={g.side} arrows={[toArrow(turn.uci, ARROW.played), ...(turn.bestUci ? [toArrow(turn.bestUci, ARROW.better)] : [])]} /> : <FinalBoard game={g} />}
      <div>
        <h2>{gameStory(g)}</h2>
        <p>{g.opening}</p>
        <p>{shortDate(g.endTime)}, against {opponentName(g)}</p>
        <p><em data-tone={rescued || g.result === 'win' ? 'good' : g.result === 'loss' ? 'bad' : undefined}>{rescued ? 'Loss, now rescued' : RESULT[g.result]}</em></p>
      </div>
    </Link>
  )
}

/** A game without a real mistake has no turning point, so show how it ended. */
function FinalBoard({ game }: { game: GameSummary }) {
  const { detail } = usePlayer()
  const [fen, setFen] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    detail(game.id).then((d) => {
      if (!d || !live) return
      const c = new Chess()
      for (const san of d.sans) c.move(san)
      setFen(c.fen())
    }, console.error)
    return () => { live = false }
    // `detail` changes with every analysed game, but always reads the same storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id])
  return fen ? <Board small fen={fen} side={game.side} /> : <div className="board-space" />
}
