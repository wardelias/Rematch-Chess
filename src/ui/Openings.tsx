import { useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import { Link } from 'wouter'
import { EARLY_SIGN } from '../core/report.ts'
import { costliestOpening, lineKey, openingHabits, openingSet, openingStats, type OpeningStats } from '../core/repertoire.ts'
import type { Side } from '../core/types.ts'
import { Board } from './Board.tsx'
import { COLOR, percent, plural } from './format.ts'
import { masteryKey, type Standing } from '../core/mastery.ts'
import { useMastery, type OpeningMastery } from './mastery.ts'
import { usePlayer } from './player.tsx'
import { Rook } from './Rook.tsx'
import { Tick } from './Tick.tsx'

export const VERDICT = { keep: 'Keep it', even: 'About even', fix: 'Fix it', early: 'Too early to tell' }
export const share = (n: number, row: OpeningStats) => percent((100 * n) / row.games)

/** Kept while the app is open, so coming back from an opening lands on the same color. */
let lastSide: Side = 'w'

/** Every opening the player meets, and how it goes. */
export function Openings() {
  const { coach } = usePlayer()
  const [side, setSide] = useState(lastSide)
  const rows = useMemo(() => openingStats(coach?.history ?? []), [coach])
  const firm = useMemo(() => rows.filter((r) => r.verdict !== 'early'), [rows])
  const mastery = useMastery(firm)
  if (!coach || (!rows.length && coach.checking)) return <><h1>Your openings</h1><p className="quiet">Reading your games…</p></>
  if (!rows.length) return <div className="message"><Rook mood="ok" /><h1>No openings yet</h1><p>Play a few rated games, or pick another time control on the Coach page.</p></div>
  const mine = rows.filter((r) => r.side === side)
  const main = mine.filter((r) => r.verdict !== 'early')
  const rare = mine.filter((r) => r.verdict === 'early')
  const pick = (s: Side) => { lastSide = s; setSide(s) }
  return (
    <>
      <FixFirst rows={rows} />
      <div className="filters" role="group" aria-label="Your color">
        {(['w', 'b'] as const).map((s) => <button key={s} aria-pressed={side === s} onClick={() => pick(s)}>As {COLOR[s]}</button>)}
      </div>
      <p className="basis openings-basis">Your {coach.scanned.classes.join(' and ')} games from the last 12 months.{coach.checking && ' Still checking for repeated mistakes, so more can show up.'}</p>
      {main.length > 0 ? <ul className="cards">{main.map((r) => <li key={r.name}><OpeningCard row={r} mastery={mastery?.get(masteryKey(r))} /></li>)}</ul>
        : <p className="quiet">No opening has {EARLY_SIGN} games as {COLOR[side]} yet.</p>}
      {rare.length > 0 && (
        <details className="more others" open={!main.length}>
          <summary>{plural(rare.length, 'other opening')} with fewer than {EARLY_SIGN} games</summary>
          <ul className="rows">{rare.map((r) => <li key={r.name}><OpeningRow row={r} label={r.name} /></li>)}</ul>
        </details>
      )}
    </>
  )
}

/** The one opening to work on first. */
function FixFirst({ rows }: { rows: OpeningStats[] }) {
  const worst = costliestOpening(rows)
  const firm = rows.some((r) => r.verdict !== 'early')
  if (!worst) {
    return (
      <div className="hero"><Rook mood={firm ? 'win' : 'ok'} />
        <div><h1>{firm ? 'Your openings hold up' : 'Still getting to know your openings'}</h1>
          <p className="lead">{firm ? 'None of the ones you play often is costing you points. Look for repeated mistakes below.' : `An opening gets a verdict after ${EARLY_SIGN} games.`}</p></div>
      </div>
    )
  }
  const rest = rows.filter((r) => r.side === worst.side && r !== worst)
  const [won, games] = [rest.reduce((n, r) => n + r.win, 0), rest.reduce((n, r) => n + r.games, 0)]
  return (
    <>
      <div className="hero"><Rook mood="ok" />
        <div><h1>Fix this first: {worst.name}</h1>
          <p className="lead">You win {share(worst.win, worst)} of your {worst.games} games with it as {COLOR[worst.side]}.{games >= EARLY_SIGN && ` In your other games as ${COLOR[worst.side]} it's ${percent((100 * won) / games)}.`}</p></div>
      </div>
      <div className="hero-acts"><Link href={`/opening/${openingSet(worst)}`} className="button primary">See what goes wrong</Link></div>
    </>
  )
}

/** Wins, draws and losses as parts of one bar. */
export function Results({ row }: { row: Pick<OpeningStats, 'win' | 'draw' | 'loss'> }) {
  return (
    <span className="results" aria-hidden="true">
      {(['win', 'draw', 'loss'] as const).map((r) => row[r] > 0 && <i key={r} data-result={r} style={{ flexGrow: row[r] }} />)}
    </span>
  )
}

/** The position an opening usually leads to. */
export function OpeningBoard({ row }: { row: OpeningStats }) {
  const { coach } = usePlayer()
  const line = coach?.lines?.[lineKey(row)]
  const at = useMemo(() => {
    if (!line) return null
    try {
      const c = new Chess()
      for (const san of line.split(' ')) c.move(san)
      const last = c.history({ verbose: true }).at(-1)!
      return { fen: c.fen(), last: last.from + last.to }
    } catch { return null }
  }, [line])
  return at ? <Board small fen={at.fen} side={row.side} last={at.last} /> : <div className="board-space" />
}

/** The three stars of an opening: lesson learned, mistakes fixed, won with it. */
export function MiniStars({ stars }: { stars: Standing['stars'] }) {
  return (
    <span className="mini-stars" role="img" aria-label={`${stars.filter(Boolean).length} of 3 stars`}>
      {stars.map((on, i) => <svg key={i} viewBox="0 0 24 24" data-on={on || undefined}><path d="M12 2l3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8l-6.3 3.6 1.5-7.1L1.8 9.4 9 8.6z" /></svg>)}
    </span>
  )
}

function OpeningCard({ row: r, mastery }: { row: OpeningStats; mastery?: OpeningMastery }) {
  const { coach } = usePlayer()
  const habits = openingHabits(r, coach!.habits).length
  return (
    <Link href={`/opening/${openingSet(r)}`} className="card">
      <OpeningBoard row={r} />
      <div>
        <h2>{r.name}</h2>
        <Results row={r} />
        <p><b>{share(r.win, r)} won</b>, {share(r.draw, r)} drawn, {plural(r.games, 'game')}</p>
        {habits > 0 && <p>{plural(habits, 'repeated mistake')}</p>}
        <span className="card-foot"><span className="badge" data-verdict={r.verdict}>{VERDICT[r.verdict]}</span>{mastery && <span className="card-level"><MiniStars stars={mastery.stars} /> Level {mastery.level}</span>}</span>
      </div>
    </Link>
  )
}

export function OpeningRow({ row: r, label, plain, learned }: { row: OpeningStats; label: string; plain?: boolean; learned?: boolean }) {
  const inside = (
    <>
      <span className="row-name"><b>{label}</b><span>{plural(r.games, 'game')}{r.verdict === 'early' && <em className="early">early sign</em>}{learned && <em className="early" data-line><Tick /> lesson learned</em>}</span></span>
      <Results row={r} />
      <strong>{share(r.win, r)}<span className="sr"> won</span></strong>
    </>
  )
  return plain ? <div className="row">{inside}</div> : <Link href={`/opening/${openingSet(r)}`} className="row">{inside}</Link>
}
