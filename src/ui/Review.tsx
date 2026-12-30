import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Link } from 'wouter'
import type { GameDetail, GameSummary, Mistake } from '../core/types.ts'
import { winChance } from '../core/score.ts'
import { SLOW_LOSS } from '../core/story.ts'
import { ARROW, Board } from './Board.tsx'
import { Chance } from './Chance.tsx'
import { EvalGraph } from './EvalGraph.tsx'
import { clockTime, opponentName, percent, seconds, severity, shortDate } from './format.ts'
import { useLine } from './hooks.ts'
import { playOn, toArrow, told } from './moves.ts'
import { usePlayer } from './player.tsx'
import { Rook, type Mood } from './Rook.tsx'
import { play } from './sound.ts'
import { Mute } from './Train.tsx'
import { moveWords } from '../core/words.ts'

export default function Review({ id, ply }: { id: string; ply: number | null }) {
  const { games, detail } = usePlayer()
  const [data, setData] = useState<GameDetail | null | undefined>(undefined)
  const game = games?.find((g) => g.id === id)
  useEffect(() => {
    let live = true
    detail(id).then((d) => live && setData(d), () => live && setData(null))
    return () => { live = false }
    // `detail` changes with every analysed game, but always reads the same storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  if (data === undefined || !games) return <p className="quiet">Loading the game…</p>
  if (!game || !data) return <p className="quiet">This game isn't saved on this device. <Link href="/games">See all games</Link></p>
  return <Loaded game={game} detail={data} start={ply} />
}

/** The moments worth stopping at: the player's mistakes, the opponent's blunders and what decided the game. */
function keyMoments(game: GameSummary, detail: GameDetail): number[] {
  const mine = game.errors.filter((m) => severity(m) !== 'slip' || m.ply === game.loss?.ply)
  return [...mine, ...detail.oppErrors.filter((m) => severity(m) === 'blunder')].map((m) => m.ply).sort((a, b) => a - b)
}

function Loaded({ game, detail, start }: { game: GameSummary; detail: GameDetail; start: number | null }) {
  const last = detail.sans.length
  const moves = useMemo(() => {
    const c = new Chess()
    return detail.sans.map((san) => c.move(san))
  }, [detail])
  const errors = useMemo(() => new Map([...detail.oppErrors, ...game.errors].map((e) => [e.ply, e])), [game, detail])
  const moments = useMemo(() => keyMoments(game, detail), [game, detail])
  const [ply, setPly] = useState(Math.min(start ?? 0, last))
  // At a key moment the board shows the position before the move, with both moves drawn on it.
  const [compare, setCompare] = useState(start !== null)
  const { view, tone, start: startLine, stop } = useLine()

  const go = (n: number) => { stop(); setPly(Math.max(0, Math.min(last, n))); setCompare(false); play('move') }
  const next = moments.find((m) => m > ply) ?? moments[0]
  const jump = () => { stop(); setPly(next); setCompare(true) }
  const now = useRef({ ply, go })
  now.current = { ply, go }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return
      const to = { ArrowLeft: now.current.ply - 1, ArrowRight: now.current.ply + 1, Home: 0, End: last }[e.key]
      if (to === undefined) return
      e.preventDefault()
      now.current.go(to)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [last])

  const move = ply ? moves[ply - 1] : null
  const error = errors.get(ply)
  const comparing = compare && error && move
  const yours = move?.color === game.side
  const chanceAt = (i: number) => (game.side === 'w' ? winChance(detail.scores[i]) : 100 - winChance(detail.scores[i]))
  const [mood, title, text] = ((): [Mood, string, string] => {
    if (view) return [tone === 'better' ? 'win' : 'sad', view.step ? `${told(view.step.move, view.step.move.color === game.side ? 'You' : 'They')}.` : 'The better line.', `Move ${view.index} of ${view.total}.`]
    if (!move) return ['ok', game.result === 'loss' && !game.you_.blunders ? SLOW_LOSS : 'Ready when you are.', moments.length ? 'Jump to a key moment, or step through the game.' : 'No big mistakes in this one. Step through it.']
    const what = `${told(move, yours ? 'You' : 'They')}.`
    if (error) return [yours ? 'sad' : 'win', what, `${yours ? error.note : theirNote(error)} ${betterWords(error)}`]
    const clock = detail.clocks[ply - 1]
    return ['ok', what, `Your win chance is ${percent(chanceAt(ply))}.${clock !== null && game.base > 0 ? ` ${yours ? 'You have' : 'They have'} ${clockTime(clock)} left.` : ''}`]
  })()

  return (
    <div className="train">
      <header className="train-head">
        <h1>{{ win: 'Win', loss: 'Loss', draw: 'Draw' }[game.result]}, {ply ? `move ${Math.ceil(ply / 2)} of ${Math.ceil(last / 2)}` : `${Math.ceil(last / 2)} moves`}</h1>
        <span className="steps">
          <button className="icon" onClick={() => go(ply - 1)} disabled={!ply} aria-label="Previous move"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
          <button className="icon" onClick={() => go(ply + 1)} disabled={ply === last} aria-label="Next move"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
        </span>
        <Mute />
      </header>
      <div className="play">
        <div className="play-board">
          <Chance value={chanceAt(comparing || view ? ply - 1 : ply)} />
          <Board side={game.side}
            fen={view?.fen ?? (comparing ? move.before : move ? move.after : new Chess().fen())}
            last={view ? view.last : comparing || !move ? null : move.from + move.to}
            tone={view && tone === 'better' ? 'good' : undefined}
            arrows={view?.arrows ?? (comparing ? [toArrow(error.uci, ARROW.played), ...(error.bestUci ? [toArrow(error.bestUci, ARROW.better)] : [])] : [])} />
        </div>
        <div className="panel">
          <p className="context">
            {shortDate(game.endTime)} against {opponentName(game)}. {game.opening}. <a href={game.url} target="_blank" rel="noreferrer">Open on chess.com</a>
          </p>
          <div className="say"><Rook key={mood} mood={mood} /><div className="bubble" aria-live="polite"><h2>{title}</h2><p>{text}</p></div></div>
          <div className="acts">
            {error && error.better.length > 0 && <button onClick={() => (view && !view.done ? stop() : (setCompare(true), startLine(error.fen, error.better, 'better')))}>{view && !view.done ? 'Stop' : 'Play the better line'}</button>}
            {next !== undefined && <button className="primary" onClick={jump}>{next > ply ? 'Next key moment' : ply && moments.length === 1 ? 'Show it again' : 'First key moment'}</button>}
          </div>
          <div className="under">
            {error && (
              <p className="basis">
                Win chance {percent(error.before)} to {percent(error.after)}{error.spent !== null && `, played in ${seconds(error.spent)}`}. {yours && <Link href={`/train/${game.id}-${ply}`}>Train this position</Link>}
              </p>
            )}
            <EvalGraph scores={detail.scores} sans={detail.sans} side={game.side} ply={ply} errors={game.errors} onSeek={go} />
            <details className="more">
              <summary>All moves</summary>
              <MoveList sans={detail.sans} ply={ply} errors={errors} onGo={go} />
            </details>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Notes are written to the player, so turn them around for the opponent's mistakes. */
const theirNote = (m: Mistake) => m.note.replace('your ', 'their ').replace('You missed', 'They missed')
export function betterWords(m: Mistake): string {
  // Some notes name the better move already.
  const best = m.bestUci && !m.note.includes(m.bestSan) && playOn(m.fen, m.bestUci)
  return best ? `Better: ${moveWords(best.move)}.` : ''
}

function MoveList({ sans, ply, errors, onGo }: { sans: string[]; ply: number; errors: Map<number, Mistake>; onGo(ply: number): void }) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-current]')
    // Scroll the list itself, never the page.
    if (el && list.current) list.current.scrollTop = el.offsetTop - list.current.clientHeight / 2
  }, [ply])
  const cell = (p: number) => p <= sans.length && (
    <button onClick={() => onGo(p)} aria-current={p === ply ? 'step' : undefined} data-kind={errors.has(p) ? severity(errors.get(p)!) : undefined}>{sans[p - 1]}</button>
  )
  return (
    <ol className="moves" ref={list}>
      {Array.from({ length: Math.ceil(sans.length / 2) }, (_, i) => <li key={i}><span>{i + 1}.</span>{cell(i * 2 + 1)}{cell(i * 2 + 2)}</li>)}
    </ol>
  )
}
