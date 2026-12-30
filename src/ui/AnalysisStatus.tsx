import { analyzer, FIRST_BATCH } from '../data/analyzer.ts'
import type { TimeClass } from '../core/types.ts'
import { plural, TIME_CLASSES } from './format.ts'
import { usePlayer, useProgress } from './player.tsx'

export function AnalysisStatus() {
  const { name, timeClass, setTimeClass, error } = usePlayer()
  const p = useProgress()
  if (error) return <p className="problem" role="alert">{error}</p>

  const inFirst = p.firstDone < FIRST_BATCH
  const left = p.pace && inFirst ? Math.ceil(((FIRST_BATCH - p.firstDone) * p.pace) / 60) : null
  const text = {
    idle: 'Getting ready…',
    loading: 'Fetching games from chess.com…',
    waiting: 'Rematch is already analysing in another tab. This one will take over when that stops.',
    running: inFirst
      ? `${p.firstDone} of your last ${FIRST_BATCH} games analysed${left ? `, about ${plural(left, 'minute')} left` : ''}.`
      : `${plural(p.done, 'game')} analysed. Carrying on with older games, so the report will keep improving.`,
    paused: `Paused after ${plural(p.done, 'game')}.`,
    done: p.done ? `All ${plural(p.done, `rated ${timeClass} game`)} analysed.` : `No rated ${timeClass} games found. Try another time control.`,
    error: p.error,
  }[p.phase]

  return (
    <div className="status" data-phase={p.phase}>
      <div className="status-line">
        <p><strong>{name}</strong> <span role={p.phase === 'error' ? 'alert' : undefined}>{text}</span></p>
        <div className="status-controls">
          <select aria-label="Time control" value={timeClass} onChange={(e) => setTimeClass(e.target.value as TimeClass)}>
            {TIME_CLASSES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
          {p.phase === 'running' && <button onClick={() => analyzer.pause()}>Pause</button>}
          {p.phase === 'paused' && <button onClick={() => analyzer.resume()}>Resume</button>}
          {p.phase === 'error' && <button onClick={() => analyzer.resume()}>Try again</button>}
        </div>
      </div>
      {(p.phase === 'running' || p.phase === 'loading') && inFirst && (
        <progress max={FIRST_BATCH} value={p.firstDone} aria-label="Games analysed" />
      )}
    </div>
  )
}
