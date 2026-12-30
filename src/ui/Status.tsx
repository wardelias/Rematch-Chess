import { analyzer, FIRST_BATCH } from '../data/analyzer.ts'
import type { GameSummary, TimeClass } from '../core/types.ts'
import { Link } from 'wouter'
import { plural, TIME_CLASSES } from './format.ts'
import { usePlayer, useProgress } from './player.tsx'

/** Still reading the first games, so there is more to come than there is to see. */
export function useLoading(): boolean {
  const { sample, games } = usePlayer()
  const { phase } = useProgress()
  return !sample && (games?.length ?? 0) < FIRST_BATCH && ['idle', 'loading', 'running', 'waiting'].includes(phase)
}

export function Status() {
  const { name, sample, timeClass, setTimeClass, games, coach } = usePlayer()
  const p = useProgress()
  const loading = useLoading()
  if (sample) return <p className="status">Sample player: <strong>{name}</strong>. <Link href="~/">Try your own games</Link></p>

  const left = p.pace && loading ? Math.ceil(((FIRST_BATCH - p.firstDone) * p.pace) / 60) : null
  const text = {
    idle: 'Getting ready…',
    loading: coach ? 'Your games are in. Looking for patterns first…' : 'Fetching games from chess.com…',
    waiting: 'Rematch is working in your other tab.',
    running: loading ? `${p.firstDone} of your last ${FIRST_BATCH} games${left ? `, about ${plural(left, 'minute')} left` : ''}` : `${plural(p.done, 'game')} analysed. Older ones are still coming in.`,
    paused: `Paused after ${plural(p.done, 'game')}.`,
    done: p.done ? `All ${plural(p.done, `rated ${timeClass} game`)} analysed.` : `No rated ${timeClass} games found. Try another time control.`,
    error: p.error,
  }[p.phase]
  return (
    <div className="status" data-phase={p.phase}>
      <p><strong>{name}</strong> <span role={p.phase === 'error' ? 'alert' : undefined}>{text}</span></p>
      <div className="status-controls">
        <select aria-label="Time control" value={timeClass} onChange={(e) => setTimeClass(e.target.value as TimeClass)}>
          {TIME_CLASSES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        {p.phase === 'running' && <button onClick={() => analyzer.pause()}>Pause</button>}
        {p.phase === 'paused' && <button onClick={() => analyzer.resume()}>Resume</button>}
        {p.phase === 'waiting' && <button onClick={() => analyzer.resume()}>Continue here</button>}
        {p.phase === 'error' && <button onClick={() => analyzer.resume()}>Try again</button>}
      </div>
      {loading && <Tiles games={games ?? []} />}
    </div>
  )
}

const LETTER = { win: 'W', loss: 'L', draw: 'D' }

/** The first games as they come in, one tile each. */
function Tiles({ games }: { games: GameSummary[] }) {
  return (
    <ul className="tiles" aria-label="Games analysed so far">
      {Array.from({ length: FIRST_BATCH }, (_, i) => {
        const g = games[i]
        return <li key={g?.id ?? i}>{g ? <Link href={`/game/${g.id}${g.loss?.ply ? `/${g.loss.ply}` : ''}`} data-result={g.result} aria-label={`Open this ${g.result}`}>{LETTER[g.result]}</Link> : <i aria-hidden="true" />}</li>
      })}
    </ul>
  )
}
