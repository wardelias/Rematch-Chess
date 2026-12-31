import { useMemo, useRef, useState } from 'react'
import { Link } from 'wouter'
import { RESCUED } from '../core/accept.ts'
import { openHabits } from '../core/habits.ts'
import { findLeaks } from '../core/history.ts'
import { dayKey, xpFor } from '../core/levels.ts'
import { buildReport, EARLY_SIGN, type Report } from '../core/report.ts'
import { solvedIt } from '../core/review.ts'
import { habitHeadline } from '../core/story.ts'
import { allPuzzles, costliest, dailyDone, puzzlesFor, resume, unsolved, type Puzzle } from '../core/training.ts'
import { award, record } from '../data/schedule.ts'
import { ARROW, Board } from './Board.tsx'
import { Details } from './Details.tsx'
import { dateRange, opponentName, percent, plural } from './format.ts'
import { Cheer, Habits } from './Habits.tsx'
import { useEngine, usePlay, useTraining, type Training } from './hooks.ts'
import { Level } from './Level.tsx'
import { toArrow } from './moves.ts'
import { usePlayer } from './player.tsx'
import { Rook } from './Rook.tsx'
import { Share } from './Share.tsx'
import { Solve } from './Solve.tsx'
import { Status, useLoading } from './Status.tsx'
import { Tick } from './Tick.tsx'
import { Week } from './Week.tsx'

/** The first screen: what keeps costing you games, and one button to work on it. */
export function Coach() {
  const { id, games, coach, name } = usePlayer()
  const report = useMemo(() => buildReport(games ?? []), [games])
  const training = useTraining(id)
  const habits = useMemo(() => openHabits(coach?.habits ?? [], (h) => Boolean(training?.progress.get(h.key)?.solved)), [coach, training])
  const loading = useLoading()
  // A finding with fewer than ten games behind it is never the headline.
  const firm = habits.filter((h) => h.times >= EARLY_SIGN)
  // One that's still to be solved goes first.
  const lead = firm.find((h) => !training?.progress.get(h.key)?.solved) ?? firm[0] ?? null
  const verdict = report.verdict.firm ? report.verdict : null
  const fixed = lead && training?.progress.get(lead.key)?.solved
  const [title, text] = lead ? [habitHeadline(lead), `Same position, same move, ${lead.times === lead.visits ? 'every time' : `${lead.times} of ${lead.visits} times`} in the last 12 months. ${fixed ? 'You\'ve fixed it on the board. Now Rematch checks your next real games for it.' : 'Fix it here, then watch for it in your next games.'}`]
    : verdict ? [verdict.title, verdict.detail]
      : loading ? ['Reading your games…', 'The first findings show up here in a moment.']
        : !report.games ? ['Nothing to read yet', 'Play a few rated games, or pick another time control.']
          : !report.record.loss ? ['No losses to explain', `You haven't lost any of these ${plural(report.games, 'game')}. Your slips are still worth a look.`]
            : ['Still getting to know you', report.verdict.detail]
  return (
    <>
      {training && <Cheer training={training} />}
      <div className="hero">
        <Rook mood="ok" />
        <div><h1>{title}</h1><p className="lead">{text}</p></div>
      </div>
      {(report.games > 0 || habits.length > 0) && (
        <div className="hero-acts">
          <TodayButton id={id} training={training} />
          {(lead || verdict) && <Share report={report} habit={lead} name={name} />}
        </div>
      )}
      <Status />
      <Level id={id} solved={training ? [...training.progress.values()].filter((p) => p.solved).length : 0} />
      <Habits training={training} />
      {training && <Week habits={coach?.habits ?? []} training={training} />}
      {training && report.games > 0 && <Costliest report={report} training={training} headline={lead !== null} />}
      <Leaks report={report} />
      {report.games > 0 && !loading && <Details report={report} />}
    </>
  )
}

/** Today's 5: not started, halfway or done. */
function TodayButton({ id, training }: { id: string; training: Training | null }) {
  const today = usePlay(id)?.today
  const mine = today?.day === dayKey(new Date()) ? resume(today, training?.progress ?? new Map()) : null
  const done = mine?.outcomes.filter((o) => o !== null).length ?? 0
  if (mine && dailyDone(mine)) return <Link href="/train" className="button done"><Tick /> Today's {done} done</Link>
  return <Link href="/train" className="button primary">{done ? `Continue: ${done} of ${mine!.puzzles.length} done` : 'Play today\'s 5'}</Link>
}

/** Solved blunders shown under the next one. The rest are on the Solved page. */
const KEPT = 3

/** The biggest throwaway, to solve right here. */
function Costliest({ report, training, headline }: { report: Report; training: Training; headline: boolean }) {
  const { games, id } = usePlayer()
  const { verdict } = report
  const getEngine = useEngine()
  const done = useRef(new Set<string>())
  const [solved, setSolved] = useState<string[]>([])
  const from = useMemo(() => {
    const cause = verdict.firm && verdict.cause ? puzzlesFor(games!, verdict.cause.key) : []
    const all = [...costliest(cause), ...costliest(allPuzzles(games!))].filter((p) => p.mistake.before >= RESCUED)
    return [...new Map(all.map((p) => [p.key, p])).values()]
  }, [games, verdict])
  const pick = (): Puzzle | null => unsolved(from, training.progress).find((p) => !done.current.has(p.key)) ?? null
  // Stays put while more games come in.
  const [puzzle, setPuzzle] = useState<Puzzle | null>(pick)
  if (!puzzle && !done.current.size) {
    const next = pick()
    if (next) setPuzzle(next)
  }
  // The ones that are solved stay in sight, right under the one to solve.
  const kept = from.filter((p) => p.key !== puzzle?.key && (solved.includes(p.key) || training.progress.get(p.key)?.solved))
  if (!puzzle && !kept.length) return null
  return (
    <section>
      <h2>{verdict.firm && headline ? verdict.title : 'Your costliest blunder'}</h2>
      {verdict.firm && headline && <p className="lead">{verdict.detail}</p>}
      {puzzle && <Solve key={puzzle.key} puzzle={puzzle} lead={null} getEngine={getEngine} inline onAnswer={(o) => {
        if (o !== 'skipped') award(id, { xp: xpFor(o, 1) }).catch(console.error)
        if (solvedIt(o)) setSolved((all) => [...all, puzzle.key])
        return record(id, puzzle, o)
      }} next="Another one"
        onNext={() => { done.current.add(puzzle.key); setPuzzle(pick()) }} />}
      {kept.length > 0 && (
        <div className="kept">
          <h3><Tick /> {plural(kept.length, 'costly blunder')} solved</h3>
          <ul className="replays">{kept.slice(0, KEPT).map((p) => (
            <li key={p.key}><Link href={`/game/${p.game!.id}/${p.mistake.ply}`} aria-label={`Solved: move ${Math.ceil(p.mistake.ply / 2)} against ${opponentName(p.game!)}. Open the game.`}>
              <Board small fen={p.mistake.fen} side={p.mistake.side} arrows={[toArrow(p.mistake.bestUci, ARROW.better)]} /><span data-state="solved">{p.mistake.bestSan}</span>
            </Link></li>
          ))}</ul>
        </div>
      )}
    </section>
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
