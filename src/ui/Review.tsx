import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Link } from 'wouter'
import type { GameDetail, GameSummary, Mistake } from '../core/types.ts'
import { formatScore } from '../core/score.ts'
import { ARROW, Board } from './Board.tsx'
import { EvalGraph } from './EvalGraph.tsx'
import { HOW_LABEL, WHAT_LABEL } from './Games.tsx'
import { clockTime, moveNumber, opponentName, plural, seconds, severity, shortDate } from './format.ts'
import { usePlayer } from './player.tsx'

export default function Review({ id, ply }: { id: string; ply: number | null }) {
  const { games, detail } = usePlayer()
  const [data, setData] = useState<GameDetail | null | undefined>(undefined)
  const game = games?.find((g) => g.id === id)
  useEffect(() => {
    let live = true
    detail(id).then((d) => live && setData(d), () => live && setData(null))
    return () => { live = false }
  }, [id, detail])
  if (data === undefined) return <p className="quiet">Loading the game…</p>
  if (!game || !data) return <p>This game isn't saved on this device. <Link href="/games">See all games</Link></p>
  return <Loaded game={game} detail={data} start={ply} />
}

function Loaded({ game, detail, start }: { game: GameSummary; detail: GameDetail; start: number | null }) {
  const last = detail.sans.length
  const [ply, setPly] = useState(Math.min(start ?? 0, last))
  // Opened from a cause: show the position the player had to solve, with both moves drawn on it.
  const [compare, setCompare] = useState(start !== null)
  const moves = useMemo(() => {
    const c = new Chess()
    return detail.sans.map((san) => c.move(san))
  }, [detail])
  const errors = useMemo(() => new Map([...game.errors, ...detail.oppErrors].map((e) => [e.ply, e])), [game, detail])
  const go = (n: number) => { setPly(Math.max(0, Math.min(last, n))); setCompare(false) }
  const goRef = useRef(go)
  goRef.current = go
  const plyRef = useRef(ply)
  plyRef.current = ply

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return
      const to = { ArrowLeft: plyRef.current - 1, ArrowRight: plyRef.current + 1, Home: 0, End: last }[e.key]
      if (to === undefined) return
      e.preventDefault()
      goRef.current(to)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [last])

  const move = ply ? moves[ply - 1] : null
  const error = errors.get(ply)
  const comparing = compare && error && move
  const deciding = game.loss?.ply ?? null
  const labels = game.loss && [WHAT_LABEL[game.loss.what], HOW_LABEL[game.loss.how]].filter(Boolean).join(', ')

  return (
    <div className="review">
      <header>
        <h1>{game.result === 'win' ? 'Win' : game.result === 'loss' ? 'Loss' : 'Draw'} against {opponentName(game)}</h1>
        <p className="quiet">{shortDate(game.endTime)}, {game.opening}, you played {game.side === 'w' ? 'White' : 'Black'}. <a href={game.url} target="_blank" rel="noreferrer">Open on chess.com</a></p>
        {labels && <p><strong>{labels}.</strong> {deciding && deciding !== ply && <button className="text" onClick={() => { setPly(deciding); setCompare(true) }}>Go to the deciding move</button>}</p>}
      </header>
      <div className="review-board">
        <Board side={game.side}
          fen={comparing ? move.before : move ? move.after : new Chess().fen()}
          last={comparing || !move ? null : move.from + move.to}
          arrows={comparing ? [
            { from: move.from, to: move.to, color: ARROW.played },
            ...(error.bestUci ? [{ from: error.bestUci.slice(0, 2), to: error.bestUci.slice(2, 4), color: ARROW.better }] : []),
          ] : []} />
        <div className="steps">
          <button onClick={() => go(0)} disabled={!ply} aria-label="First move">«</button>
          <button onClick={() => go(ply - 1)} disabled={!ply} aria-label="Previous move">‹</button>
          <button onClick={() => go(ply + 1)} disabled={ply === last} aria-label="Next move">›</button>
          <button onClick={() => go(last)} disabled={ply === last} aria-label="Last move">»</button>
        </div>
      </div>
      <div className="review-side">
        <EvalGraph scores={detail.scores} sans={detail.sans} side={game.side} ply={ply} errors={game.errors} onSeek={go} />
        <MoveNote game={game} detail={detail} ply={ply} error={error} deciding={ply === deciding} comparing={Boolean(comparing)} onCompare={() => setCompare(!compare)} />
        <MoveList sans={detail.sans} ply={ply} errors={errors} onGo={go} />
        <p className="basis">You: {Math.round(game.you_.accuracy)}% accuracy, {plural(game.you_.blunders, 'blunder')}. Opponent: {Math.round(game.opp_.accuracy)}%, {plural(game.opp_.blunders, 'blunder')}.</p>
      </div>
    </div>
  )
}

function MoveNote({ game, detail, ply, error, deciding, comparing, onCompare }: {
  game: GameSummary; detail: GameDetail; ply: number; error?: Mistake; deciding: boolean; comparing: boolean; onCompare(): void
}) {
  if (!ply) return <div className="note"><p>Step through the game with the buttons or your arrow keys.</p></div>
  const yours = (ply % 2 === 1) === (game.side === 'w')
  const clock = detail.clocks[ply - 1]
  const kind = error && { blunder: 'Blunder', mistake: 'Mistake', slip: 'Small slip' }[severity(error)]
  return (
    <div className="note" data-kind={error ? severity(error) : undefined}>
      <p className="note-title">
        <strong>{moveNumber(ply)} {detail.sans[ply - 1]}</strong> {deciding ? `${kind}, and the deciding move` : kind ?? (yours ? 'Your move' : 'Opponent\'s move')}
      </p>
      {error && <p>{yours ? error.note : error.note.replace('your ', 'their ').replace('You missed', 'They missed')}</p>}
      {error && <p className="quiet">Win chance {Math.round(error.before)}% to {Math.round(error.after)}%{error.spent !== null && `, played in ${seconds(error.spent)} with ${clockTime(error.clock!)} on the clock`}.</p>}
      {!error && <p className="quiet">Score {formatScore(detail.scores[ply])}{clock !== null && game.base > 0 && `, ${clockTime(clock)} left`}</p>}
      {error && error.better.length > 0 && <p>Better: <span className="line">{error.better.join(' ')}</span></p>}
      {error && (
        <div className="actions">
          <button onClick={onCompare}>{comparing ? 'Show what happened' : 'Show the better move'}</button>
          {yours && <Link className="button" href={`/train/${game.id}-${ply}`}>Train this</Link>}
        </div>
      )}
    </div>
  )
}

function MoveList({ sans, ply, errors, onGo }: { sans: string[]; ply: number; errors: Map<number, Mistake>; onGo(ply: number): void }) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-current]')
    // Scroll the list itself, never the page.
    if (el && list.current) list.current.scrollTop = el.offsetTop - list.current.clientHeight / 2
  }, [ply])
  const rows = Array.from({ length: Math.ceil(sans.length / 2) }, (_, i) => i)
  const cell = (p: number) => p <= sans.length && (
    <button onClick={() => onGo(p)} aria-current={p === ply ? 'step' : undefined} data-kind={errors.has(p) ? severity(errors.get(p)!) : undefined}>{sans[p - 1]}</button>
  )
  return (
    <ol className="moves" ref={list}>
      {rows.map((i) => <li key={i}><span className="quiet">{i + 1}.</span>{cell(i * 2 + 1)}{cell(i * 2 + 2)}</li>)}
    </ol>
  )
}
