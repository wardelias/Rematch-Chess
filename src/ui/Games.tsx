import { useMemo, useState } from 'react'
import { Link } from 'wouter'
import type { GameSummary } from '../core/types.ts'
import { opponentName, plural, shortDate } from './format.ts'
import { usePlayer } from './player.tsx'

export const WHAT_LABEL = { hung: 'Hung piece', tactic: 'Missed tactic', opening: 'Bad opening', endgame: 'Weak endgame', outplayed: 'Slowly outplayed', none: 'Position was still playable' } as const
export const HOW_LABEL = { rushed: 'Rushed', time: 'Time trouble', thrown: 'Thrown win', none: null } as const

const FILTERS = [{ key: 'all', label: 'All' }, { key: 'loss', label: 'Losses' }, { key: 'win', label: 'Wins' }, { key: 'draw', label: 'Draws' }] as const
const PAGE = 50

export function Games() {
  const { games } = usePlayer()
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all')
  const [shown, setShown] = useState(PAGE)
  const list = useMemo(() => (games ?? []).filter((g) => filter === 'all' || g.result === filter), [games, filter])
  return (
    <>
      <h1>Games</h1>
      <div className="filters" role="group" aria-label="Show">
        {FILTERS.map((f) => <button key={f.key} aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setShown(PAGE) }}>{f.label}</button>)}
      </div>
      {list.length === 0 ? <p className="quiet">No games to show here yet.</p> : (
        <ul className="games">{list.slice(0, shown).map((g) => <GameRow key={g.id} game={g} />)}</ul>
      )}
      {list.length > shown && <button onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</button>}
    </>
  )
}

function GameRow({ game: g }: { game: GameSummary }) {
  const labels = g.loss && [WHAT_LABEL[g.loss.what], HOW_LABEL[g.loss.how]].filter(Boolean).join(', ')
  return (
    <li>
      <Link href={`/game/${g.id}${g.loss?.ply ? `/${g.loss.ply}` : ''}`}>
        <span className="result" data-result={g.result}>{g.result}</span>
        <span className="game-main">{g.opponent.name ? opponentName(g) : `Rated ${g.opponent.rating}`}<span className="quiet">{g.opening}</span></span>
        <span className="game-why">{labels || `${plural(g.you_.blunders, 'blunder')}, ${Math.round(g.you_.accuracy)}% accuracy`}</span>
        <span className="quiet game-date">{shortDate(g.endTime)}</span>
      </Link>
    </li>
  )
}
