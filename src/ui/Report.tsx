import { useMemo, useState } from 'react'
import { Link } from 'wouter'
import { buildReport, EARLY_SIGN, type Cause, type CompareRow, type Report as ReportData, type SpeedCheck } from '../core/report.ts'
import { dateRange, moveNumber, opponentName, plural, seconds, shortDate } from './format.ts'
import { usePlayer } from './player.tsx'
import { downloadShareCard } from './share-card.ts'

export function Report() {
  const { games, name, timeClass } = usePlayer()
  const report = useMemo(() => buildReport(games ?? []), [games])
  if (!report.games) return <p className="quiet">The first results show up here after a few games.</p>
  const { verdict, record } = report
  const losses = record.loss

  return (
    <>
      <section className="verdict" data-firm={verdict.firm}>
        <h1>{verdict.title}</h1>
        <p className="lead">{verdict.detail}</p>
        <div className="actions">
          {verdict.cause && <TrainLink cause={verdict.cause} primary />}
          {verdict.firm && <ShareButton report={report} name={name} timeClass={timeClass} />}
        </div>
        <p className="basis">
          Based on {plural(report.games, `rated ${timeClass} game`)}, {dateRange(report.from, report.to)}: {plural(record.win, 'win')}, {plural(losses, 'loss', 'losses')}, {plural(record.draw, 'draw')}.
        </p>
      </section>

      {losses > 0 && (
        <div className="columns">
          <Causes title="What decided your losses" causes={report.what} losses={losses}
            note={report.notLost.length ? `${plural(report.notLost.length, 'other loss', 'other losses')} ended while your position was still playable, so no move decided ${report.notLost.length === 1 ? 'it' : 'them'}.` : null} />
          <Causes title="How it happened" causes={report.how} losses={losses}
            note={howNote(report)} />
        </div>
      )}

      <Compare rows={report.compare} />
      {report.speed && report.how.some((c) => c.key === 'rushed') && <SpeedNote speed={report.speed} />}
    </>
  )
}

function howNote({ how, record, heldWinLosses }: ReportData): string | null {
  const labelled = how.reduce((n, c) => n + c.examples.length, 0)
  const parts: string[] = []
  const thrown = how.find((c) => c.key === 'thrown')?.examples.length ?? 0
  if (heldWinLosses > thrown) parts.push(`Each loss gets one label. In all, you lost ${plural(heldWinLosses, 'game')} after being +2 or better, and ${heldWinLosses - thrown} of those are counted under another label.`)
  if (!how.some((c) => c.key === 'time')) parts.push('None came down to time trouble.')
  if (record.loss > labelled) parts.push(`${plural(record.loss - labelled, 'loss', 'losses')} fit none of these.`)
  return parts.join(' ') || null
}

function ShareButton({ report, name, timeClass }: { report: ReportData; name: string; timeClass: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  return (
    <button disabled={state === 'busy'} onClick={async () => {
      setState('busy')
      try { await downloadShareCard(report, name, timeClass); setState('idle') } catch (e) { console.error(e); setState('failed') }
    }}>{state === 'failed' ? 'Couldn\'t make the card. Try again' : 'Download share card'}</button>
  )
}

const trainable = (c: Cause) => new Set(c.examples.filter((e) => e.ply && e.game.errors.some((m) => m.ply === e.ply)).map((e) => e.game.id)).size

function TrainLink({ cause, primary }: { cause: Cause; primary?: boolean }) {
  const n = trainable(cause)
  if (!n) return null
  return <Link href={`/train/${cause.key}`} className={primary ? 'button primary' : 'button'}>Train {n === 1 ? 'this position' : `these ${n} positions`}</Link>
}

function Causes({ title, causes, losses, note }: { title: string; causes: Cause[]; losses: number; note: string | null }) {
  const most = Math.max(...causes.map((c) => c.examples.length), 1)
  return (
    <section>
      <h2>{title}</h2>
      <ol className="causes">
        {causes.map((c) => <CauseRow key={c.key} cause={c} losses={losses} share={c.examples.length / most} />)}
      </ol>
      {note && <p className="basis">{note}</p>}
    </section>
  )
}

const SHOWN = 5

function CauseRow({ cause, losses, share }: { cause: Cause; losses: number; share: number }) {
  const [all, setAll] = useState(false)
  const n = cause.examples.length
  return (
    <li>
      <details>
        <summary>
          <span className="cause-title">{cause.title}</span>
          <span className="cause-count">{n} of {plural(losses, 'loss', 'losses')}{cause.early && <span className="early" title={`Fewer than ${EARLY_SIGN} games behind this`}>early sign</span>}</span>
          <span className="bar" aria-hidden="true"><span style={{ width: `${share * 100}%` }} data-early={cause.early} /></span>
        </summary>
        <div className="cause-body">
          <p>{cause.meaning}</p>
          <p><strong>Try this:</strong> {cause.fix}</p>
          <TrainLink cause={cause} />
          <ul className="examples">
            {(all ? cause.examples : cause.examples.slice(0, SHOWN)).map(({ game, ply }) => {
              const move = game.errors.find((m) => m.ply === ply)
              return (
                <li key={game.id}>
                  <Link href={`/game/${game.id}${ply ? `/${ply}` : ''}`}>
                    <span className="move">{move ? `${moveNumber(move.ply)} ${move.san}` : 'Open game'}</span>
                    <span>{shortDate(game.endTime)}, against {opponentName(game)}{move?.spent != null && `, played in ${seconds(move.spent)}`}</span>
                    {move && <span className="quiet">{move.note}</span>}
                  </Link>
                </li>
              )
            })}
          </ul>
          {n > SHOWN && <button className="text" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${n} games`}</button>}
        </div>
      </details>
    </li>
  )
}

const value = (r: CompareRow, n: number) =>
  r.unit === 's' ? `${n.toFixed(1)}s` : r.unit === '%' ? `${Math.round(n)}%` : n.toFixed(2)

function Compare({ rows }: { rows: CompareRow[] }) {
  if (!rows.length) return null
  return (
    <section>
      <h2>You and your opponents</h2>
      <p>Your opponents played the same games at about your level, so they show what's normal. Except for time, shorter bars are better.</p>
      <p className="legend"><span data-side="you">You</span><span data-side="opp">Opponents</span></p>
      <ul className="compare">
        {rows.map((r) => {
          const max = Math.max(r.you, r.opp) || 1
          return (
            <li key={r.key}>
              <p className="compare-label">{r.label}<span className="quiet">{r.sample}{r.early && <span className="early">early sign</span>}</span></p>
              <div className="pair">
                {(['you', 'opp'] as const).map((side) => (
                  <div key={side} className="pair-row" data-side={side}>
                    <span className="sr">{side === 'you' ? 'You' : 'Opponents'}</span>
                    <span className="pair-bar" style={{ width: `${(82 * r[side]) / max}%` }} />
                    <span className="pair-value">{value(r, r[side])}</span>
                  </div>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function SpeedNote({ speed: s }: { speed: SpeedCheck }) {
  const quickIsWorse = s.fastRate > s.slowRate
  return (
    <section className="aside">
      <h2>Is speed really the cause?</h2>
      <p>
        After the opening, {s.fastRate.toFixed(1)}% of your moves played in 5 seconds or less were blunders ({plural(s.fastMoves, 'move')}), against {s.slowRate.toFixed(1)}% of your slower ones ({plural(s.slowMoves, 'move')}).
        {quickIsWorse ? ' Your quick moves are the riskier ones.' : ' People play easy moves quickly and slow down in hard positions, so this doesn\'t show that slow moves are worse.'}
      </p>
      {s.halves && (
        <p>
          You scored {Math.round(s.halves.fast)}% in the {s.halves.games} games you played fastest and {Math.round(s.halves.slow)}% in the {s.halves.games} you played slowest.
          {s.halves.slow - s.halves.fast >= 5 ? ' Slowing down goes with better results.' : ' Slower games didn\'t go clearly better, so treat speed as the place to look first, not as proof.'}
        </p>
      )}
    </section>
  )
}
