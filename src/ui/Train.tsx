import { useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Link } from 'wouter'
import { levelOf, nextCombo, starsFor, XP, xpFor } from '../core/levels.ts'
import type { Outcome } from '../core/review.ts'
import { playable, unsolved, type Puzzle } from '../core/training.ts'
import { award, follow, loadProgress, record, updatePlay } from '../data/schedule.ts'
import { ARROW, Board } from './Board.tsx'
import { loadTraining, NO_TRAINING, useEngine, usePlay } from './hooks.ts'
import { Stars, Xp } from './Level.tsx'
import { Monster } from './Monster.tsx'
import { toArrow } from './moves.ts'
import { usePlayer, useProgress } from './player.tsx'
import { Rook, type Mood } from './Rook.tsx'
import { findSet, type TrainingSet } from './sets.ts'
import { Solve, type Lead } from './Solve.tsx'
import { play, useMuted } from './sound.ts'

interface Round { set: TrainingSet; leads: (Lead | null)[] }

export default function Train({ set }: { set: string | null }) {
  const player = usePlayer()
  const { games, coach, id } = player
  const [round, setRound] = useState<Round | null>(null)
  const [count, setCount] = useState(0)
  const { phase, error } = useProgress()
  const ready = Boolean(games?.length || coach?.habits.length)
  const latest = useRef(player)
  latest.current = player

  // Fixed at the start, so games that finish analysing meanwhile don't reshuffle it.
  useEffect(() => {
    if (!ready) return
    let live = true
    void (async () => {
      const training = await loadTraining(id).catch(() => NO_TRAINING)
      const { games, coach, timeClass, detail } = latest.current
      const found = findSet(set, { games: games ?? [], coach, timeClass, training })
      const { boss, all } = found
      // The fight begins: these positions stay with this boss from now on.
      if (boss && all.length && !training.roster.some(([key]) => key === boss)) {
        await updatePlay(id, () => ({ roster: [...training.roster, [boss, all.map((p) => p.key)]] })).catch(console.error)
      }
      const leads = await Promise.all(found.round.map((p) => p.habit?.lead ?? (p.game && detail(p.game.id).then((d) => d && leadTo(d.sans, p.mistake.ply), () => null))))
      if (live) setRound({ set: found, leads })
    })()
    return () => { live = false }
  }, [ready, id, set, count])

  if (!ready) {
    return phase === 'done'
      ? <Message title="Nothing to train yet" actions={<Link href="/" className="button primary">Back to Coach</Link>}>Positions come from your own rated games. Play a few, or pick another time control on the Coach screen.</Message>
      : phase === 'error' ? <Message title="No positions yet" actions={<Link href="/" className="button primary">Back to Coach</Link>}>{error ?? 'Your games couldn\'t be loaded.'}</Message>
        : <Message title="Almost ready">Your first position shows up here once a few games are analysed.</Message>
  }
  if (!round) return <p className="quiet">Setting up the board…</p>
  const { kind, title, all, round: puzzles } = round.set
  if (!puzzles.length) {
    const done = all.length > 0
    return (
      <Message mood={done ? 'win' : 'ok'} title={!done ? 'Nothing to train yet' : kind === 'today' ? 'All caught up!' : kind === 'boss' ? `${title} is beaten!` : `${title}: all solved!`}
        actions={kind === 'boss' ? <Link href="/bosses" className="button primary">See the bosses</Link> : <Link href="/" className="button primary">Back to Coach</Link>}>
        {!done ? 'Positions come from your own mistakes. Check back when more games are analysed.'
          : kind === 'today' ? 'Nothing is due right now. Play some real games and come back.' : 'You found every move in this set. Now do it in a real game.'}
      </Message>
    )
  }
  return <Session key={count} round={round} again={() => { setRound(null); setCount(count + 1) }} />
}

function leadTo(sans: string[], ply: number): Lead | null {
  if (ply < 2) return null
  const chess = new Chess()
  for (const san of sans.slice(0, ply - 2)) chess.move(san)
  const fen = chess.fen()
  const m = chess.move(sans[ply - 2])
  return { fen, uci: m.from + m.to }
}

function Message({ mood = 'ok', title, children, actions }: { mood?: Mood; title: string; children: string; actions?: React.ReactNode }) {
  return (
    <div className="message">
      <Rook mood={mood} />
      <h1>{title}</h1>
      <p>{children}</p>
      {actions && <div className="acts">{actions}</div>}
    </div>
  )
}

function Session({ round: { set, leads }, again }: { round: Round; again(): void }) {
  const { id } = usePlayer()
  const puzzles = set.round
  const [index, setIndex] = useState(0)
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  const [combo, setCombo] = useState(0)
  const [won, setWon] = useState<number[]>([])
  const getEngine = useEngine()
  useEffect(() => { window.scrollTo(0, 0) }, [index])

  const gain = (xp: number, inARow = 0) => {
    if (xp) setWon((all) => [...all, xp])
    award(id, { xp, combo: inARow }).catch(console.error)
  }
  if (index >= puzzles.length) return <Summary set={set} outcomes={outcomes} won={won.reduce((a, b) => a + b, 0)} again={again} />
  const puzzle = puzzles[index]
  const left = set.left - outcomes.filter(solvedIt).length
  const answer = async (o: Outcome) => {
    setOutcomes((all) => [...all, o])
    const next = nextCombo(combo, o)
    setCombo(next)
    if (o !== 'skipped') gain(xpFor(o, next) + (set.boss && solvedIt(o) && left === 1 ? XP.boss : 0), next)
    // From here on, real games show whether the habit is gone.
    if (puzzle.habit && o !== 'skipped') await follow(id, puzzle.habit.id)
    return record(id, puzzle.key, o)
  }
  return (
    <div className="train">
      <header className="train-head">
        <h1>{set.title}</h1>
        {set.boss ? <Health left={left} total={playableCount(set)} /> : <Dots total={puzzles.length} now={index} outcomes={outcomes} />}
        {combo > 1 && <span key={combo} className="combo" role="status" aria-label={`${combo} in a row`}>×{combo}</span>}
        {won.length > 0 && <span key={won.length} className="gain" aria-hidden="true">+{won.at(-1)} XP</span>}
        <Mute />
      </header>
      <Solve key={puzzle.key} puzzle={puzzle} lead={leads[index]} getEngine={getEngine} onAnswer={answer} combo={combo}
        boss={set.boss && { key: set.boss, left }} onKept={() => gain(XP.playedOut)}
        onNext={() => setIndex(index + 1)} next={index === puzzles.length - 1 ? 'Finish' : 'Next'} />
    </div>
  )
}

/** A boss is as big as what's left to solve plus what's solved already. */
const playableCount = (set: TrainingSet) => Math.max(set.left, set.all.length)

function Health({ left, total }: { left: number; total: number }) {
  return (
    <div className="health" role="img" aria-label={`Boss health: ${left} of ${total}`}>
      {Array.from({ length: total }, (_, i) => <i key={i} data-on={i < left || undefined} />)}
    </div>
  )
}

const solvedIt = (o: Outcome | undefined) => o === 'clean' || o === 'helped'

function Dots({ total, now, outcomes }: { total: number; now: number; outcomes: Outcome[] }) {
  return (
    <div className="dots" role="img" aria-label={`Position ${now + 1} of ${total}. ${outcomes.filter(solvedIt).length} solved.`}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} data-state={solvedIt(outcomes[i]) ? 'solved' : outcomes[i] === 'shown' ? 'missed' : outcomes[i] ? 'skipped' : i === now ? 'now' : undefined} />
      ))}
    </div>
  )
}

export function Mute() {
  const [muted, toggle] = useMuted()
  return (
    <button className="icon" onClick={toggle} aria-pressed={muted} aria-label="Mute sounds" title={muted ? 'Sound is off' : 'Sound is on'}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9.5v5h3.5L13 19V5L7.5 9.5z" className="fill" />
        {muted ? <path d="M16.5 9.5l5 5m0-5l-5 5" /> : <path d="M16.5 9a4.2 4.2 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" />}
      </svg>
    </button>
  )
}

const RESULT: Record<Outcome, string> = { clean: 'First try', helped: 'Solved', shown: 'Comes back', skipped: 'Skipped' }

function Summary({ set, outcomes, won, again }: { set: TrainingSet; outcomes: Outcome[]; won: number; again(): void }) {
  const { id } = usePlayer()
  const { kind, round, all, boss } = set
  const [left, setLeft] = useState<{ left: number; total: number } | null>(null)
  const solved = outcomes.filter(solvedIt).length
  const missed = outcomes.filter((o) => o === 'shown').length
  const saved = usePlay(id)
  const stars = starsFor(outcomes)
  const levelUp = saved?.xp !== undefined && won > 0 && levelOf(saved.xp).level > levelOf(saved.xp - won).level
  useEffect(() => { if (stars) award(id, { stars }).catch(console.error) }, [id, stars])
  useEffect(() => { if (levelUp) play('level') }, [levelUp])
  useEffect(() => {
    if (solved) play('done')
    void loadProgress(id).then((p) => setLeft({ left: unsolved(all, p).length, total: playable(all, p).length }), console.error)
  }, [id, all, solved])

  const beaten = Boolean(boss && left?.left === 0)
  const title = beaten ? `${set.title} is beaten!` : solved === round.length ? (solved === 1 ? 'Solved!' : `All ${solved} solved!`) : `${solved} of ${round.length} solved`
  const text = beaten ? 'The next boss is waiting.' : missed ? `The ${missed === 1 ? 'one' : 'ones'} you missed will come back tomorrow.` : kind === 'habits' ? 'Now do it in a real game.' : boss && solved ? `${set.title} felt that.` : 'You saw what you missed in the real games.'
  return (
    <div className="summary">
      <div className="summary-top">
        {boss ? <Monster boss={boss} state={beaten ? 'beaten' : solved ? 'hurt' : undefined} /> : <Rook mood={solved > round.length / 2 ? 'win' : 'ok'} />}
        <div><h1>{title}</h1><p>{text}</p></div>
      </div>
      <div className="earned">
        <Stars count={stars} />
        {won > 0 && <p><strong>+{won} XP</strong>{levelUp && <span className="badge" data-status="improving">Level up!</span>}</p>}
        {saved && <Xp xp={saved.xp ?? 0} />}
      </div>
      {left && left.total > 0 && kind !== 'today' && kind !== 'one' && (
        <div className="left">
          <p><strong>{set.title}</strong> <span>{left.left ? `${left.left} of ${left.total} left` : 'All solved'}</span></p>
          <div className="meter" data-boss={boss && ''}><i style={{ width: `${(100 * (boss ? left.left : left.total - left.left)) / left.total}%` }} /></div>
        </div>
      )}
      <ul className="replays">
        {round.map((p, i) => <li key={p.key}><Replay puzzle={p} label={`Position ${i + 1}, ${RESULT[outcomes[i]]}.`} state={solvedIt(outcomes[i]) ? 'solved' : outcomes[i] === 'shown' ? 'missed' : undefined}>{RESULT[outcomes[i]]}</Replay></li>)}
      </ul>
      <div className="acts">
        {beaten ? <Link href="/bosses" className="button primary">See the bosses</Link> : <button className="primary" onClick={again}>{boss ? 'Fight on' : kind === 'today' ? 'Five more' : 'Next set'}</button>}
        <Link href="/" className="button">Back to Coach</Link>
      </div>
    </div>
  )
}

function Replay({ puzzle: p, label, state, children }: { puzzle: Puzzle; label: string; state?: string; children: string }) {
  const card = <><Board small fen={p.mistake.fen} side={p.mistake.side} arrows={[toArrow(p.mistake.uci, ARROW.played), toArrow(p.mistake.bestUci, ARROW.better)]} /><span data-state={state}>{children}</span></>
  return p.game
    ? <Link href={`/game/${p.game.id}/${p.mistake.ply}`} aria-label={`${label} Open the game.`}>{card}</Link>
    : <a href={p.habit!.seen.at(-1)!.url} target="_blank" rel="noreferrer" aria-label={`${label} Open the last game on chess.com.`}>{card}</a>
}
