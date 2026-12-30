import { useMemo, useRef, useState } from 'react'
import { Link } from 'wouter'
import { RESCUED } from '../core/accept.ts'
import { topHabits, type Habit } from '../core/habits.ts'
import { findLeaks, openingScores, type OpeningScore } from '../core/history.ts'
import { buildReport, EARLY_SIGN, type Report } from '../core/report.ts'
import { habitHeadline } from '../core/story.ts'
import { allPuzzles, costliest, habitSet, puzzlesFor, unsolved, type Puzzle } from '../core/training.ts'
import { openingSet } from '../core/trouble.ts'
import { record } from '../data/schedule.ts'
import { ARROW, Board } from './Board.tsx'
import { Details } from './Details.tsx'
import { dateRange, percent, plural, TIME_CLASSES } from './format.ts'
import { useEngine, useTraining, type Training } from './hooks.ts'
import { toArrow } from './moves.ts'
import { usePlayer } from './player.tsx'
import { Rook } from './Rook.tsx'
import { Share } from './Share.tsx'
import { Solve } from './Solve.tsx'
import { Status, useLoading } from './Status.tsx'

/** The first screen: what keeps costing you games, and one button to work on it. */
export function Coach() {
  const { id, games, coach, name } = usePlayer()
  const report = useMemo(() => buildReport(games ?? []), [games])
  const habits = useMemo(() => topHabits(coach?.habits ?? []), [coach])
  const training = useTraining(id)
  const loading = useLoading()
  // A finding with fewer than ten games behind it is never the headline.
  const lead = habits.find((h) => h.times >= EARLY_SIGN) ?? null
  const verdict = report.verdict.firm ? report.verdict : null
  const [title, text] = lead ? [habitHeadline(lead), `Same position, same move, ${lead.times === lead.visits ? 'every time' : `${lead.times} of ${lead.visits} times`} in the last 12 months. Fix it here, then watch for it in your next games.`]
    : verdict ? [verdict.title, verdict.detail]
      : loading ? ['Reading your games…', 'The first findings show up here in a moment.']
        : !report.games ? ['Nothing to read yet', 'Play a few rated games, or pick another time control.']
          : !report.record.loss ? ['No losses to explain', `You haven't lost any of these ${plural(report.games, 'game')}. Your slips are still worth a look.`]
            : ['Still getting to know you', report.verdict.detail]
  return (
    <>
      <div className="hero">
        <Rook mood="ok" />
        <div><h1>{title}</h1><p className="lead">{text}</p></div>
      </div>
      {(report.games > 0 || habits.length > 0) && (
        <div className="hero-acts">
          <Link href="/train" className="button primary">Play today's 5</Link>
          {(lead || verdict) && <Share report={report} habit={lead} name={name} />}
        </div>
      )}
      <Status />
      <Habits habits={habits} training={training} />
      {training && report.games > 0 && <Costliest report={report} training={training} headline={lead !== null} />}
      <div className="two">
        <Openings />
        <Leaks report={report} />
      </div>
      {report.games > 0 && !loading && <Details report={report} />}
    </>
  )
}

/** With this many games, having no repeated mistake means something. */
const MANY = 200

function Habits({ habits, training }: { habits: Habit[]; training: Training | null }) {
  const { coach, sample } = usePlayer()
  if (!coach?.scanned.games) return null
  const { checking, scanned } = coach
  const classes = scanned.classes.map((c) => TIME_CLASSES.find((t) => t.key === c)!.label)
  return (
    <section>
      <h2>Moves you keep repeating</h2>
      <p className="lead">{classes.join(' and ')}, last 12 months, {plural(scanned.games, 'game')}.</p>
      {checking && !sample && <p className="basis" role="status">{checking.total ? `Checking your repeated moves with the engine: ${checking.done} of ${checking.total}.` : 'Looking for moves you repeat…'}</p>}
      {habits.length > 0 ? (
        <>
          <ul className="cards">{habits.map((h) => <li key={h.id}><HabitCard habit={h} solved={Boolean(training?.progress.get(h.key)?.solved)} /></li>)}</ul>
          <Link href="/train/habits" className="button wide">{habits.length === 1 ? 'Fix this habit' : `Fix all ${habits.length}`}</Link>
        </>
      ) : !checking && <p className="basis">No costly move that you've repeated three times or more{scanned.games < MANY ? ' yet' : '. That\'s rare, and good'}.</p>}
    </section>
  )
}

function HabitCard({ habit: h, solved }: { habit: Habit; solved: boolean }) {
  return (
    <Link href={`/train/${habitSet(h)}`} className="card">
      <Board small fen={h.mistake.fen} side={h.mistake.side} arrows={[toArrow(h.mistake.uci, ARROW.played), toArrow(h.mistake.bestUci, ARROW.better)]} />
      <div>
        <h3>{h.free ? `The free ${h.free}` : h.opening}</h3>
        <p>You play <b>{h.mistake.san}</b>. Stronger: <b>{h.mistake.bestSan}</b></p>
        <p>{solved ? <em data-tone="good">Fixed here. Now do it live.</em> : <em data-tone="bad">{h.times} of {h.visits} times</em>}{h.times < EARLY_SIGN && <span className="early">early sign</span>}</p>
      </div>
    </Link>
  )
}

/** The biggest throwaway, to solve right here. */
function Costliest({ report, training, headline }: { report: Report; training: Training; headline: boolean }) {
  const { games, id } = usePlayer()
  const { verdict } = report
  const getEngine = useEngine()
  const done = useRef(new Set<string>())
  const pick = (): Puzzle | null => {
    const cause = verdict.firm && verdict.cause ? puzzlesFor(games!, verdict.cause.key) : []
    const from = [...costliest(cause), ...costliest(allPuzzles(games!))].filter((p) => p.mistake.before >= RESCUED && !done.current.has(p.key))
    return unsolved(from, training.progress)[0] ?? null
  }
  // Stays put while more games come in.
  const [puzzle, setPuzzle] = useState<Puzzle | null>(pick)
  if (!puzzle && !done.current.size) {
    const next = pick()
    if (next) setPuzzle(next)
  }
  if (!puzzle) return null
  return (
    <section>
      <h2>{verdict.firm && headline ? verdict.title : 'Your costliest blunder'}</h2>
      {verdict.firm && headline && <p className="lead">{verdict.detail}</p>}
      <Solve key={puzzle.key} puzzle={puzzle} lead={null} getEngine={getEngine} inline onAnswer={(o) => record(id, puzzle.key, o)} next="Another one"
        onNext={() => { done.current.add(puzzle.key); setPuzzle(pick()) }} />
    </section>
  )
}

const VERDICT = { keep: 'keep', fair: 'even', fix: 'fix' }

function Openings() {
  const { coach, timeClass } = usePlayer()
  const rows = useMemo(() => openingScores(coach?.history ?? [], timeClass), [coach, timeClass])
  if (!coach?.scanned.games) return null
  return (
    <section>
      <h2>Your openings</h2>
      <p className="lead">Your {timeClass} score, last 6 months. Tap one to see where it goes wrong.</p>
      {!rows.length && <p className="basis">An opening shows up here after {EARLY_SIGN} games with it.</p>}
      {(['w', 'b'] as const).map((side) => rows.some((r) => r.side === side) && (
        <div key={side}>
          <h3 className="openings-side">As {side === 'w' ? 'White' : 'Black'}</h3>
          <ul className="openings">{rows.filter((r) => r.side === side).map((r) => <li key={r.name}><OpeningRow row={r} /></li>)}</ul>
        </div>
      ))}
    </section>
  )
}

function OpeningRow({ row: r }: { row: OpeningScore }) {
  return (
    <Link href={`/opening/${openingSet(r)}`} className="opening" data-verdict={r.verdict}>
      <span className="opening-name"><b>{r.name}</b> <span>{r.games} games, {VERDICT[r.verdict]}</span></span>
      <span className="meter"><i style={{ width: `${r.score}%` }} /></span>
      <strong>{r.score}%</strong>
    </Link>
  )
}

function Leaks({ report }: { report: Report }) {
  const { coach, timeClass } = usePlayer()
  const leaks = useMemo(() => findLeaks(coach?.history ?? [], timeClass), [coach, timeClass])
  const cards: { key: string; value: string; text: string; early: boolean }[] = []

  const held = report.compare.find((c) => c.key === 'conversion')
  if (held && report.heldWinLosses) {
    const gap = held.you - held.opp
    cards.push({
      key: 'thrown', value: plural(report.heldWinLosses, 'lost win'), early: held.early,
      text: `You were clearly ahead in ${report.heldWinLosses} of your ${plural(report.record.loss, 'loss', 'losses')}. You fail to win ${percent(held.you)} of your winning positions, your opponents ${percent(held.opp)} of theirs${Math.abs(gap) < 5 ? ', so it\'s about even' : ''}.`,
    })
  }
  for (const l of leaks) {
    if (l.key === 'long') cards.push({ key: l.key, value: `${l.value}% in long games`, early: l.early, text: `Your score in ${l.games} games of 60 moves or more, so your opponents took ${100 - l.value}%. In ${l.rest} games of 10 to 39 moves you score ${l.against}%.` })
    if (l.key === 'tilt') cards.push({ key: l.key, value: `${l.value}% after a loss`, early: l.early, text: `Your score in the next game of the same session, over ${l.games} games. After a win it's ${l.against}%, over ${l.rest}.` })
    if (l.key === 'color') cards.push({ key: l.key, value: `${l.value}% as ${l.side === 'w' ? 'White' : 'Black'}`, early: l.early, text: `Over ${l.games} games. With the other color you score ${l.against}%, over ${l.rest}.` })
  }
  const phases = report.compare.filter((c) => c.key === 'opening' || c.key === 'endgame').sort((a, b) => b.you / (b.opp || 1) - a.you / (a.opp || 1))
  if (phases[0]) {
    const [p] = phases
    const end = p.key === 'endgame'
    cards.push({
      key: 'phase', value: `${Math.round(p.you)} points per ${end ? 'endgame' : 'opening'}`, early: p.early,
      text: `Win chance you give away ${end ? 'every 10 endgame moves' : 'in your first 10 moves'}, on average over ${p.sample}. Your opponents give away ${Math.round(p.opp)}${Math.abs(p.you - p.opp) < 0.1 * p.opp ? ', so it\'s about even' : ''}.`,
    })
  }
  if (!cards.length) return null
  return (
    <section>
      <h2>Where the points go</h2>
      <p className="lead">Your {timeClass} games{report.games > 0 && `. Wins and phases from ${plural(report.games, 'analysed game')}, ${dateRange(report.from, report.to)}`}.</p>
      <ul className="leaks">{cards.map((c) => <li key={c.key}><b>{c.value}</b>{c.early && <span className="early">early sign</span>}<p>{c.text}</p></li>)}</ul>
    </section>
  )
}
