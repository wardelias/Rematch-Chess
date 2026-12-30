import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Move } from 'chess.js'
import { Link } from 'wouter'
import { pickSet, puzzlesFor, unsolved, type Puzzle } from '../core/training.ts'
import { MATE, winChance } from '../core/score.ts'
import type { Evaluation, UciEngine } from '../core/uci.ts'
import { startEngine } from '../data/engine-browser.ts'
import { loadProgress, record, type Outcome } from '../data/schedule.ts'
import { ARROW, Board, type BoardArrow } from './Board.tsx'
import { Coach, type Mood } from './Coach.tsx'
import { opponentName, plural, seconds, shortDate } from './format.ts'
import { usePlayer } from './player.tsx'
import { play, useMuted } from './sound.ts'
import { capital, moveWords, PIECE_NAME, replyWords, TEASE } from './words.ts'

const LIMIT = { depth: 16, nodes: 1_500_000 }
/** A move is right if it keeps the win chance within this many points of the engine's best. */
const RIGHT = 5
const CLOSE = 10
/** Wrong tries before "Show me" appears. */
const TRIES = 2

const SET_TITLE: Record<string, string> = {
  hung: 'Hung pieces', tactic: 'Missed tactics', opening: 'Bad openings', endgame: 'Weak endgames', outplayed: 'Slowly outplayed',
  rushed: 'Rushed moves', time: 'Time trouble', thrown: 'Thrown wins',
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** The opponent's move that led to the position, so it can be played on the board first. */
interface Lead { fen: string; uci: string }
interface Round { puzzles: Puzzle[]; leads: (Lead | null)[] }

export default function Train({ set }: { set: string | null }) {
  const { games, id, detail } = usePlayer()
  const [round, setRound] = useState<Round | null>(null)
  const [count, setCount] = useState(0)
  const ready = Boolean(games?.length)
  const latest = useRef(games)
  latest.current = games
  const cause = Boolean(set && SET_TITLE[set])

  // Fixed at the start, so games that finish analysing meanwhile don't reshuffle it.
  useEffect(() => {
    if (!ready) return
    let live = true
    void (async () => {
      const progress = await loadProgress(id).catch(() => new Map())
      const all = puzzlesFor(latest.current!, set)
      const puzzles = set && !cause ? all : pickSet(all, progress, cause, Date.now())
      const leads = await Promise.all(puzzles.map((p) => detail(p.game.id).then((d) => d && leadTo(d.sans, p.mistake.ply), () => null)))
      if (live) setRound({ puzzles, leads })
    })()
    return () => { live = false }
    // `detail` changes with every analysed game, but always reads the same storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, id, set, cause, count])

  if (!ready) return <Message title="Almost ready">Your first position shows up here once a few games are analysed.</Message>
  if (!round) return <p className="quiet">Setting up the board…</p>
  if (!round.puzzles.length) {
    const beaten = cause && puzzlesFor(games!, set).length > 0
    return (
      <Message mood={beaten ? 'win' : 'ok'} title={beaten ? `${SET_TITLE[set!]}: all solved!` : 'Nothing to train yet'}
        actions={<><Link href="/train" className="button primary">{beaten ? 'Train the rest' : 'Try again'}</Link><Link href="/" className="button">See my report</Link></>}>
        {beaten ? 'You found every move in this set. New ones join when you lose that way again.' : 'Positions come from your own blunders. Check back when more games are analysed.'}
      </Message>
    )
  }
  return <Session key={count} round={round} set={set} cause={cause} again={() => { setRound(null); setCount(count + 1) }} />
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
      <Coach mood={mood} />
      <h1>{title}</h1>
      <p>{children}</p>
      {actions && <div className="acts">{actions}</div>}
    </div>
  )
}

function Session({ round: { puzzles, leads }, set, cause, again }: { round: Round; set: string | null; cause: boolean; again(): void }) {
  const { id } = usePlayer()
  const [index, setIndex] = useState(0)
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  const engine = useRef<Promise<UciEngine> | null>(null)
  const getEngine = useCallback(() => (engine.current ??= startEngine()), [])
  useEffect(() => () => {
    void engine.current?.then((e) => e.close(), () => {})
    engine.current = null
  }, [])

  useEffect(() => { window.scrollTo(0, 0) }, [index])

  if (index >= puzzles.length) return <Summary puzzles={puzzles} outcomes={outcomes} set={set} cause={cause} again={again} />
  const puzzle = puzzles[index]
  return (
    <div className="train">
      <header className="train-head">
        <h1>{cause ? SET_TITLE[set!] : set ? 'One position' : 'Your mistakes'}</h1>
        <Dots total={puzzles.length} now={index} outcomes={outcomes} />
        <Mute />
      </header>
      <Solve key={puzzle.key} puzzle={puzzle} lead={leads[index]} getEngine={getEngine}
        onAnswer={(o) => { setOutcomes((all) => [...all, o]); return record(id, puzzle.key, o) }}
        onNext={() => setIndex(index + 1)} isLast={index === puzzles.length - 1} />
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

function Mute() {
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

function Summary({ puzzles, outcomes, set, cause, again }: { puzzles: Puzzle[]; outcomes: Outcome[]; set: string | null; cause: boolean; again(): void }) {
  const { games, id } = usePlayer()
  const [left, setLeft] = useState<{ left: number; total: number } | null>(null)
  const solved = outcomes.filter(solvedIt).length
  const latest = useRef(games)
  latest.current = games
  useEffect(() => {
    if (solved) play('done')
    const all = puzzlesFor(latest.current!, cause ? set : null)
    void loadProgress(id).then((p) => setLeft({ left: unsolved(all, p).length, total: all.length }), console.error)
  }, [id, set, cause, solved])

  const missed = outcomes.filter((o) => o === 'shown').length
  const title = solved === puzzles.length ? (solved === 1 ? 'Solved!' : `All ${solved} solved!`) : `${solved} of ${puzzles.length} solved`
  return (
    <div className="summary">
      <div className="summary-top">
        <Coach mood={solved > puzzles.length / 2 ? 'win' : 'ok'} />
        <div>
          <h1>{title}</h1>
          <p>{missed ? `The ${missed === 1 ? 'one' : 'ones'} you missed will come back for a rematch.` : 'You saw what you missed in the real games.'}</p>
        </div>
      </div>
      {left && left.total > 0 && (
        <div className="left">
          <p><strong>{cause ? SET_TITLE[set!] : 'All your mistakes'}</strong> <span>{left.left ? `${left.left} of ${left.total} left` : 'All solved'}</span></p>
          <div className="meter"><i style={{ width: `${(100 * (left.total - left.left)) / left.total}%` }} /></div>
        </div>
      )}
      <ul className="replays">
        {puzzles.map((p, i) => (
          <li key={p.key}>
            <Link href={`/game/${p.game.id}/${p.mistake.ply}`} aria-label={`Position ${i + 1}, ${RESULT[outcomes[i]]}. Open the game.`}>
              <Board small fen={p.mistake.fen} side={p.mistake.side} arrows={[toArrow(p.mistake.uci, ARROW.played), toArrow(p.mistake.bestUci, ARROW.better)]} />
              <span data-state={solvedIt(outcomes[i]) ? 'solved' : outcomes[i] === 'shown' ? 'missed' : undefined}>{RESULT[outcomes[i]]}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="acts">
        {set && !cause
          ? <Link href="/train" className="button primary">Train more</Link>
          : left?.left === 0 && cause ? <Link href="/train" className="button primary">Train the rest</Link> : <button className="primary" onClick={again}>Next set</button>}
        <Link href="/" className="button">See my report</Link>
      </div>
    </div>
  )
}

const RESULT: Record<Outcome, string> = { clean: 'First try', helped: 'Solved', shown: 'Comes back', skipped: 'Skipped' }

const toArrow = (uci: string, color: string): BoardArrow => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), color })

function playOn(fen: string, move: string): { fen: string; uci: string; move: Move } | null {
  const c = new Chess(fen)
  try {
    const m = c.move(/^[a-h][1-8][a-h][1-8]/.test(move) ? { from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] } : move)
    return { fen: c.fen(), uci: m.from + m.to + (m.promotion ?? ''), move: m }
  } catch {
    return null
  }
}

function finished(fen: string): Evaluation | null {
  const c = new Chess(fen)
  if (c.isCheckmate()) return { score: c.turn() === 'w' ? -MATE : MATE, pv: [], depth: 0 }
  return c.isDraw() ? { score: 0, pv: [], depth: 0 } : null
}

type Step =
  | { at: 'intro' | 'ask' | 'unclear' }
  | { at: 'checking'; uci: string }
  /** `reply` is the opponent's answer, already on the board. */
  | { at: 'wrong'; uci: string; reply: string | null; chance: number; close: boolean }
  | { at: 'right'; uci: string; chance: number; shown: boolean }
  /** Walks through the real game's move, the reply and the better move. Plays on by itself up to `until`. */
  | { at: 'recap'; uci: string; frame: number; until: number }

interface Frame { stage: 0 | 1 | 2; fen: string; last: string | null; tone?: 'good' | 'bad'; arrows: BoardArrow[]; chance: number; ms: number }
const STAGES = ['You played', 'Why it failed', 'Better move']
const PRAISE = ['Yes!', 'Got it!', 'Nice find!', 'That\'s it!', 'Sharp!']

function Solve({ puzzle, lead, getEngine, onAnswer, onNext, isLast }: {
  puzzle: Puzzle; lead: Lead | null; getEngine(): Promise<UciEngine>; onAnswer(o: Outcome): Promise<Date>; onNext(): void; isLast: boolean
}) {
  const { mistake: m, game, times } = puzzle
  const [step, setStep] = useState<Step>({ at: lead && !still() ? 'intro' : 'ask' })
  const [hint, setHint] = useState(0)
  const [tries, setTries] = useState(0)
  const [due, setDue] = useState<Date | null>(null)
  const [failed, setFailed] = useState(false)
  const helped = useRef(false)
  const chanceOf = useCallback((e: Evaluation) => (m.side === 'w' ? winChance(e.score) : 100 - winChance(e.score)), [m.side])

  // Look deeper than the report did while the player thinks.
  const base = useRef<Promise<Evaluation> | null>(null)
  const deepBase = useCallback(() => (base.current ??= getEngine().then((e) => e.evaluate(m.fen, LIMIT))), [getEngine, m.fen])
  const [best, setBest] = useState(m.bestUci)
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const top = await deepBase()
        // Once a hint has pointed somewhere, stick with that move.
        if (live && top.pv.length && !helped.current) setBest(top.pv[0])
        const played = playOn(m.fen, m.uci)!
        const actual = finished(played.fen) ?? (await (await getEngine()).evaluate(played.fen, LIMIT))
        if (live && chanceOf(top) - chanceOf(actual) < RIGHT) setStep((s) => (s.at === 'ask' ? { at: 'unclear' } : s))
      } catch (e) {
        console.error(e)
        if (live) setFailed(true)
      }
    })()
    return () => { live = false }
  }, [chanceOf, deepBase, getEngine, m])

  const recap = useMemo<Frame[]>(() => {
    const mine = playOn(m.fen, m.uci)!
    const reply = m.punish[0] ? playOn(mine.fen, m.punish[0]) : null
    const better = playOn(m.fen, best)
    const frames: Frame[] = [
      { stage: 0, fen: m.fen, last: null, arrows: [toArrow(m.uci, ARROW.played)], chance: m.before, ms: 1900 },
      { stage: 1, fen: mine.fen, last: m.uci, tone: 'bad', arrows: [], chance: m.after, ms: 750 },
    ]
    if (reply) frames.push({ stage: 1, fen: reply.fen, last: reply.uci, tone: 'bad', arrows: [toArrow(reply.uci, ARROW.played)], chance: m.after, ms: 3000 })
    frames.push({ stage: 2, fen: m.fen, last: null, arrows: [toArrow(best, ARROW.better)], chance: m.before, ms: 900 })
    if (better) frames.push({ stage: 2, fen: better.fen, last: best, tone: 'good', arrows: [toArrow(best, ARROW.better)], chance: m.before, ms: 0 })
    return frames
  }, [m, best])

  // Everything that moves on by itself.
  useEffect(() => {
    let next: Step | null = null
    let ms = 0
    if (step.at === 'intro') { next = { at: 'ask' }; ms = 650 }
    if (step.at === 'right' && !still()) { next = { at: 'recap', uci: step.uci, frame: 0, until: recap.length - 1 }; ms = 1700 }
    if (step.at === 'recap' && step.frame < step.until) { next = { ...step, frame: step.frame + 1 }; ms = recap[step.frame].ms }
    if (!next) return
    const go = next
    const t = setTimeout(() => {
      setStep(go)
      if (go.at === 'ask' || (go.at === 'recap' && recap[go.frame].last)) play('move')
    }, ms)
    return () => clearTimeout(t)
  }, [step, recap])

  const showStage = (stage: number) => {
    const of = recap.map((f, i) => (f.stage === stage ? i : -1)).filter((i) => i >= 0)
    const uci = step.at === 'right' || step.at === 'recap' ? step.uci : best
    setStep({ at: 'recap', uci, frame: still() ? of[of.length - 1] : of[0], until: of[of.length - 1] })
  }

  const finish = (uci: string, chance: number, shown: boolean) => {
    play(shown ? 'move' : 'right')
    setStep({ at: 'right', uci, chance, shown })
    onAnswer(shown ? 'shown' : helped.current ? 'helped' : 'clean').then(setDue, console.error)
  }

  const wrong = (uci: string, reply: string | null, chance: number, close = false) => {
    if (!close) helped.current = true
    setTries((n) => n + 1)
    play(close ? 'move' : 'wrong')
    setStep({ at: 'wrong', uci, reply, chance, close })
  }

  const onMove = useCallback(async (uci: string) => {
    const after = playOn(m.fen, uci)!
    if (uci === best) return finish(uci, m.before, false)
    play('move')
    setStep({ at: 'checking', uci })
    // Long enough to see your own move land before the answer comes.
    const seen = wait(still() ? 0 : 600)
    if (uci === m.uci) { await seen; return wrong(uci, m.punish[0] ?? null, m.after) }
    try {
      const top = await deepBase()
      const result = finished(after.fen) ?? (await (await getEngine()).evaluate(after.fen, LIMIT))
      const drop = chanceOf(top) - chanceOf(result)
      if (drop <= RIGHT) return finish(uci, chanceOf(result), false)
      await seen
      wrong(uci, drop <= CLOSE ? null : result.pv[0] ?? null, chanceOf(result), drop <= CLOSE)
    } catch (e) {
      console.error(e)
      setFailed(true)
      setStep({ at: 'ask' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, best, chanceOf, deepBase, getEngine])

  const giveHint = () => {
    helped.current = true
    play('hint')
    setHint(hint + 1)
  }

  const answered = step.at === 'right' || step.at === 'recap'
  const frame = step.at === 'recap' ? recap[step.frame] : null
  const tried = step.at === 'checking' || step.at === 'wrong' || step.at === 'right' ? playOn(m.fen, step.uci)! : null
  const reply = step.at === 'wrong' && step.reply ? playOn(tried!.fen, step.reply) : null

  const chance = Math.round(frame ? frame.chance : step.at === 'wrong' || step.at === 'right' ? step.chance : m.before)
  const view = frame ?? (reply ? { fen: reply.fen, last: reply.uci, tone: 'bad' as const, arrows: [toArrow(reply.uci, ARROW.played)] }
    : tried ? { fen: tried.fen, last: tried.uci, tone: step.at === 'right' ? 'good' as const : undefined, arrows: [] }
      : step.at === 'intro' ? { fen: lead!.fen, last: null, arrows: [] }
        : { fen: m.fen, last: lead?.uci ?? null, arrows: [] })

  const [mood, title, text] = ((): [Mood, string, string] => {
    const spent = m.spent !== null ? `, after ${seconds(m.spent)}` : ''
    switch (step.at) {
      case 'intro':
      case 'ask': {
        const piece = PIECE_NAME[new Chess(m.fen).get(best.slice(0, 2) as 'a1')?.type ?? 'p']
        if (hint > 1) return ['ok', `Move your ${piece} there.`, 'From one glowing square to the other.']
        if (hint) return ['ok', `Use your ${piece}.`, 'Where does it do the most good?']
        if (tries) return ['ok', 'Go again.', `You're ${m.side === 'w' ? 'White' : 'Black'}. There's a better move.`]
        return ['ok', 'Find a better move.', `You're ${m.side === 'w' ? 'White' : 'Black'}. ${times > 1 ? `You've slipped here in ${plural(times, 'game')}` : `${TEASE[m.kind]}${spent}`}.`]
      }
      case 'checking': return ['ok', `${capital(moveWords(tried!.move))}…`, 'Let\'s see the reply.']
      case 'wrong': {
        if (step.close) return ['ok', 'Good, not the best.', `You'd keep a ${chance}% win chance. There's something stronger.`]
        const drop = `Your win chance drops to ${chance}%.`
        return ['sad', reply ? replyWords(reply.move) : 'Not that one.', step.uci === m.uci ? `Same move as in the game. ${drop}` : drop]
      }
      case 'right':
        return step.shown ? ['ok', `It was ${moveWords(tried!.move)}.`, 'Watch why. This one comes back soon.']
          : ['win', `${PRAISE[m.ply % PRAISE.length]} ${capital(moveWords(tried!.move))}.`, step.uci === best ? 'Game rescued.' : 'That works too. Game rescued.']
      case 'unclear': return ['ok', 'Skip this one.', 'A deeper look says your move was about as good as any.']
      case 'recap': {
        if (frame!.stage === 0) return ['ok', `You played ${moveWords(playOn(m.fen, m.uci)!.move)}.`, m.spent !== null ? `It took you ${seconds(m.spent)}.` : 'That was the turning point.']
        if (frame!.stage === 1) return ['sad', 'Here\'s why it failed.', m.note]
        const other = step.uci !== best ? 'Your move works too, but this is the strongest.' : `It keeps your win chance at ${Math.round(m.before)}%.`
        return ['win', `Better: ${moveWords(playOn(m.fen, best)!.move)}.`, other]
      }
    }
  })()

  const next = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (answered) next.current?.focus({ preventScroll: true }) }, [answered])

  return (
    <div className="play">
      <div className="play-board">
        <div className="chance" data-level={chance >= 60 ? 'good' : chance >= 40 ? 'even' : 'bad'}><span>Your win chance</span><div><i style={{ width: `${chance}%` }} /></div><b>{chance}%</b></div>
        <Board fen={view.fen} side={m.side} last={view.last} tone={view.tone} arrows={view.arrows}
          hints={step.at === 'ask' ? [best.slice(0, 2), best.slice(2, 4)].slice(0, hint) : []}
          shake={step.at === 'wrong' && !step.close} burst={step.at === 'right' && !step.shown ? step.uci.slice(2, 4) : null}
          onMove={step.at === 'ask' ? onMove : undefined} />
      </div>
      <div className="panel" data-at={step.at}>
        <p className="context">
          Move {Math.ceil(m.ply / 2)} against {opponentName(game)}, {shortDate(game.endTime)}.
          {answered && <> <Link href={`/game/${game.id}/${m.ply}`}>See the full game</Link></>}
        </p>
        <div className="say">
          <Coach key={mood} mood={mood} />
          <div className="bubble" aria-live="polite"><h2>{title}</h2><p>{text}</p></div>
        </div>
        {failed && <p className="problem" role="alert">The chess engine stopped, so only the best move can be checked. Refresh to restart it.</p>}
        <div className="acts" data-answered={answered || undefined}>
          {answered && (
            <div className="stages" role="group" aria-label="Replay on the board">
              {STAGES.map((s, i) => <button key={s} aria-pressed={frame?.stage === i} data-kind={i === 2 ? 'good' : 'bad'} onClick={() => showStage(i)}>{s}</button>)}
            </div>
          )}
          {step.at === 'wrong' && <button className="primary" onClick={() => setStep({ at: 'ask' })}>Try again</button>}
          {(step.at === 'ask' || step.at === 'intro') && hint < 2 && <button className="primary" onClick={giveHint}>{hint ? 'Bigger hint' : 'Hint'}</button>}
          {(step.at === 'ask' || step.at === 'wrong') && tries >= TRIES && <button onClick={() => finish(best, m.before, true)}>Show me</button>}
          {step.at === 'unclear' && <button className="primary" onClick={() => { void onAnswer('skipped'); onNext() }}>{isLast ? 'Finish' : 'Next'}</button>}
          {answered && <button ref={next} className="primary go" onClick={onNext}>{isLast ? 'Finish' : 'Next'}</button>}
        </div>
        {answered && due && <p className="context back">Comes back for a check on {shortDate(due.getTime() / 1000)}.</p>}
      </div>
    </div>
  )
}
