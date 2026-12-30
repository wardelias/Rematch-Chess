import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Link } from 'wouter'
import { puzzlesFor, type Puzzle } from '../core/training.ts'
import { MATE, winChance } from '../core/score.ts'
import { toSan } from '../core/tactics.ts'
import type { Evaluation, UciEngine } from '../core/uci.ts'
import { startEngine } from '../data/engine-browser.ts'
import { dueDates, record, type Outcome } from '../data/schedule.ts'
import { ARROW, Board } from './Board.tsx'
import { opponentName, shortDate } from './format.ts'
import { usePlayer } from './player.tsx'

const SESSION = 10
const LIMIT = { depth: 16, nodes: 1_500_000 }
/** A move is right if it keeps the win chance within this many points of the engine's best. */
const RIGHT = 5
const CLOSE = 10

const SET_TITLE: Record<string, string> = {
  hung: 'Hung pieces', tactic: 'Missed tactics', opening: 'Bad openings', endgame: 'Weak endgames', outplayed: 'Slowly outplayed',
  rushed: 'Rushed moves', time: 'Time trouble', thrown: 'Thrown wins',
}

export default function Train({ set }: { set: string | null }) {
  const { games, id } = usePlayer()
  const [session, setSession] = useState<{ puzzles: Puzzle[]; next: number | null } | null>(null)
  const [round, setRound] = useState(0)
  const ready = Boolean(games?.length)
  const latest = useRef(games)
  latest.current = games

  // Fixed at the start, so games that finish analysing meanwhile don't reshuffle it.
  useEffect(() => {
    if (!ready) return
    let live = true
    void dueDates(id).catch(() => new Map<string, number>()).then((due) => {
      if (!live) return
      const all = puzzlesFor(latest.current!, set)
      if (set) return setSession({ puzzles: all, next: null })
      const now = Date.now()
      const open = all.filter((p) => (due.get(p.key) ?? 0) <= now).sort((a, b) => Number(due.has(b.key)) - Number(due.has(a.key)))
      const later = all.map((p) => due.get(p.key) ?? 0).filter((t) => t > now)
      setSession({ puzzles: open.slice(0, SESSION), next: later.length ? Math.min(...later) : null })
    })
    return () => { live = false }
  }, [ready, id, set, round])

  if (!ready) return <p className="quiet">Training positions show up here once a few games are analysed.</p>
  if (!session) return <p className="quiet">Picking positions…</p>
  if (!session.puzzles.length) {
    return (
      <div className="narrow">
        <h1>{session.next ? 'Nothing to review right now' : 'No positions to train yet'}</h1>
        <p>{session.next ? `Your next position comes back on ${shortDate(session.next / 1000)}. You can still train a cause from the report.` : 'Positions come from your own blunders. Check back when more games are analysed.'}</p>
        <Link href="/" className="button">Back to the report</Link>
      </div>
    )
  }
  return <Session key={round} puzzles={session.puzzles} title={set ? SET_TITLE[set] ?? 'One position' : 'Your mistakes'} again={() => { setSession(null); setRound(round + 1) }} />
}

function Session({ puzzles, title, again }: { puzzles: Puzzle[]; title: string; again(): void }) {
  const { id } = usePlayer()
  const [index, setIndex] = useState(0)
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  const engine = useRef<Promise<UciEngine> | null>(null)
  const getEngine = useCallback(() => (engine.current ??= startEngine()), [])
  useEffect(() => () => {
    void engine.current?.then((e) => e.close(), () => {})
    engine.current = null
  }, [])

  if (index >= puzzles.length) {
    const clean = outcomes.filter((o) => o === 'clean').length
    return (
      <div className="narrow">
        <h1>{outcomes.length ? `${clean} of ${outcomes.length} solved first try` : 'Session finished'}</h1>
        <p>The ones you missed come back sooner. The ones you solved come back after a longer gap.</p>
        <div className="actions">
          <button className="primary" onClick={again}>Train more</button>
          <Link href="/" className="button">Back to the report</Link>
        </div>
      </div>
    )
  }
  const puzzle = puzzles[index]
  return (
    <>
      <div className="train-head">
        <h1>{title}</h1>
        <p className="quiet">{index + 1} of {puzzles.length}</p>
      </div>
      <Solve key={puzzle.key} puzzle={puzzle} getEngine={getEngine}
        onAnswer={async (o) => { setOutcomes((all) => [...all, o]); return record(id, puzzle.key, o) }}
        onNext={() => setIndex(index + 1)} isLast={index === puzzles.length - 1} />
    </>
  )
}

type Step =
  | { at: 'try' }
  | { at: 'checking'; uci: string }
  | { at: 'wrong' | 'close'; uci: string; san: string; why: string }
  | { at: 'done'; uci: string; san: string; shown: boolean }
  | { at: 'unclear' }

function finished(fen: string): Evaluation | null {
  const c = new Chess(fen)
  if (c.isCheckmate()) return { score: c.turn() === 'w' ? -MATE : MATE, pv: [], depth: 0 }
  return c.isDraw() ? { score: 0, pv: [], depth: 0 } : null
}

function Solve({ puzzle, getEngine, onAnswer, onNext, isLast }: {
  puzzle: Puzzle; getEngine(): Promise<UciEngine>; onAnswer(o: Outcome): Promise<Date>; onNext(): void; isLast: boolean
}) {
  const { mistake: m, game, times } = puzzle
  const [step, setStep] = useState<Step>({ at: 'try' })
  const [hint, setHint] = useState(false)
  const [due, setDue] = useState<Date | null>(null)
  const [failed, setFailed] = useState(false)
  const missed = useRef(false)
  const chance = useCallback((e: Evaluation) => (m.side === 'w' ? winChance(e.score) : 100 - winChance(e.score)), [m.side])
  const after = useCallback((uci: string) => {
    const c = new Chess(m.fen)
    const move = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    return { fen: c.fen(), san: move.san }
  }, [m.fen])

  // Look deeper than the report did while the player thinks.
  const base = useRef<Promise<Evaluation> | null>(null)
  const deepBase = useCallback(() => (base.current ??= getEngine().then((e) => e.evaluate(m.fen, LIMIT))), [getEngine, m.fen])
  const [best, setBest] = useState({ uci: m.bestUci, line: m.better })
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const top = await deepBase()
        if (live && top.pv.length) setBest({ uci: top.pv[0], line: toSan(m.fen, top.pv, 6) })
        const played = after(m.uci)
        const actual = finished(played.fen) ?? (await (await getEngine()).evaluate(played.fen, LIMIT))
        if (live && chance(top) - chance(actual) < RIGHT) setStep((s) => (s.at === 'try' ? { at: 'unclear' } : s))
      } catch (e) {
        console.error(e)
        if (live) setFailed(true)
      }
    })()
    return () => { live = false }
  }, [after, chance, deepBase, getEngine, m])

  const finish = (uci: string, san: string, shown: boolean) => {
    setStep({ at: 'done', uci, san, shown })
    onAnswer(shown ? 'shown' : missed.current || hint ? 'helped' : 'clean').then(setDue, console.error)
  }

  const onMove = async (uci: string) => {
    const { fen, san } = after(uci)
    if (uci === m.uci) {
      missed.current = true
      return setStep({ at: 'wrong', uci, san, why: `That's what you played in the game. ${m.note}` })
    }
    if (uci === best.uci) return finish(uci, san, false)
    setStep({ at: 'checking', uci })
    try {
      const top = await deepBase()
      const result = finished(fen) ?? (await (await getEngine()).evaluate(fen, LIMIT))
      const drop = chance(top) - chance(result)
      if (drop <= RIGHT) return finish(uci, san, false)
      const reply = toSan(fen, result.pv, 1)[0]
      if (drop <= CLOSE) return setStep({ at: 'close', uci, san, why: 'That\'s playable, but there\'s a stronger move.' })
      missed.current = true
      setStep({ at: 'wrong', uci, san, why: `${reply ? `After ${reply}, your` : 'Your'} win chance falls from ${Math.round(chance(top))}% to ${Math.round(chance(result))}%.` })
    } catch (e) {
      console.error(e)
      setFailed(true)
      setStep({ at: 'try' })
    }
  }

  const asking = step.at === 'try' || step.at === 'wrong' || step.at === 'close'
  const board = useMemo(() => (step.at === 'done' || step.at === 'checking' ? after(step.uci).fen : m.fen), [step, after, m.fen])
  const arrow = (uci: string, color: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), color })

  return (
    <div className="review">
      <div className="review-board">
        <Board fen={board} side={m.side} hint={hint && asking ? best.uci.slice(0, 2) : null}
          last={step.at === 'done' || step.at === 'checking' ? step.uci : null}
          arrows={step.at === 'wrong' || step.at === 'close' ? [arrow(step.uci, ARROW.played)] : []}
          onMove={asking ? onMove : undefined} />
      </div>
      <div className="review-side">
        <div className="note" aria-live="polite" data-kind={step.at === 'wrong' ? 'blunder' : step.at === 'done' && !step.shown ? 'right' : undefined}>
          {step.at === 'try' && <><p className="note-title"><strong>{m.side === 'w' ? 'White' : 'Black'} to move.</strong> Find a better move than the one you played.</p>
            <p className="quiet">Move {Math.ceil(m.ply / 2)} against {opponentName(game)}, {shortDate(game.endTime)}.{times > 1 && ` You've gone wrong here ${times} times.`}</p></>}
          {step.at === 'checking' && <p>Checking your move…</p>}
          {(step.at === 'wrong' || step.at === 'close') && <><p className="note-title"><strong>{step.san}</strong> {step.at === 'wrong' ? 'isn\'t it.' : 'is close.'}</p><p>{step.why} Try another move.</p></>}
          {step.at === 'unclear' && <><p className="note-title"><strong>Skip this one.</strong></p><p>A deeper look says your move, {m.san}, was about as good as anything else here.</p></>}
          {step.at === 'done' && (
            <>
              <p className="note-title"><strong>{step.san}</strong> {step.shown ? 'was the move.' : step.uci === best.uci ? 'is the best move.' : 'works.'}</p>
              {best.line.length > 1 && <p>Best line: <span className="line">{best.line.join(' ')}</span></p>}
              <p>In the game you played <strong>{m.san}</strong>. {m.note}</p>
              {due && <p className="quiet">This position comes back on {shortDate(due.getTime() / 1000)}.</p>}
            </>
          )}
        </div>
        {failed && <p className="problem" role="alert">The chess engine stopped, so only the listed best move can be checked. Refresh the page to restart it.</p>}
        <div className="actions">
          {(step.at === 'done' || step.at === 'unclear') && <button className="primary" autoFocus onClick={onNext}>{isLast ? 'Finish' : 'Next position'}</button>}
          {asking && !hint && <button onClick={() => setHint(true)}>Hint</button>}
          {asking && <button onClick={() => best.uci && finish(best.uci, after(best.uci).san, true)}>Show the answer</button>}
          <Link className="button" href={`/game/${game.id}/${m.ply}`}>See the game</Link>
        </div>
      </div>
    </div>
  )
}
