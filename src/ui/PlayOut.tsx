import { useCallback, useEffect, useRef, useState } from 'react'
import { winChance } from '../core/score.ts'
import { canPlayOut, floorFrom, judgePlay, PLAY_OUT } from '../core/playout.ts'
import type { Side } from '../core/types.ts'
import type { Evaluation, UciEngine } from '../core/uci.ts'
import { ARROW, Board } from './Board.tsx'
import { Chance } from './Chance.tsx'
import { plural } from './format.ts'
import { finished, playOn, still, toArrow, wait, type Played } from './moves.ts'
import { Rook, type Mood } from './Rook.tsx'
import { play } from './sound.ts'
import { capital, moveWords, replyWords } from '../core/words.ts'

/** Quick enough to feel like a game, and far stronger than the player. */
const LIMIT = { depth: 13, nodes: 600_000 }

interface Spot { fen: string; uci: string | null; left: number; chance: number; said: string | null }
type State =
  | ({ at: 'yours' | 'theirs' } & Spot)
  | ({ at: 'slipped'; back: Spot; reply: Played | null } & Spot)
  | ({ at: 'kept'; mate: boolean } & Spot)

export { canPlayOut }

/** Plays a solved position on against the engine, to practise keeping what the good move won. */
export function PlayOut({ fen, uci, side, start, getEngine, onKept, onNext, next }: {
  fen: string; uci: string; side: Side; start: number; getEngine(): Promise<UciEngine>; onKept(): void; onNext(): void; next: string
}) {
  const [state, setState] = useState<State>({ at: 'theirs', fen, uci, left: PLAY_OUT, chance: start, said: null })
  const [failed, setFailed] = useState(false)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const floor = floorFrom(start)

  const look = useCallback(async (at: string): Promise<Evaluation> => finished(at) ?? (await getEngine()).evaluate(at, LIMIT), [getEngine])
  const chanceOf = useCallback((e: Evaluation) => (side === 'w' ? winChance(e.score) : 100 - winChance(e.score)), [side])

  /** The engine answers, then it's the player's turn again. */
  const answer = useCallback(async (from: Spot, known?: Evaluation) => {
    try {
      const [found] = await Promise.all([known ?? look(from.fen), wait(still() ? 0 : 700)])
      if (!live.current) return
      const reply = found.pv[0] ? playOn(from.fen, found.pv[0]) : null
      if (!reply) return
      play('move')
      const spot = { fen: reply.fen, uci: reply.uci, left: from.left, chance: chanceOf(found), said: replyWords(reply.move) }
      if (finished(reply.fen)) { onKept(); setState({ at: 'kept', mate: false, ...spot }) } else setState({ at: 'yours', ...spot })
    } catch (e) {
      console.error(e)
      if (live.current) setFailed(true)
    }
  }, [look, chanceOf, onKept])

  const begun = useRef(false)
  useEffect(() => {
    if (begun.current) return
    begun.current = true
    void answer({ fen, uci, left: PLAY_OUT, chance: start, said: null })
  }, [answer, fen, uci, start])

  const onMove = async (move: string) => {
    if (state.at !== 'yours') return
    const { fen: was, uci: last, left, chance: before, said } = state
    const mine = playOn(was, move)
    if (!mine) return
    play('move')
    setState({ at: 'theirs', fen: mine.fen, uci: mine.uci, left: left - 1, chance: before, said: null })
    try {
      const [found] = await Promise.all([look(mine.fen), wait(still() ? 0 : 350)])
      if (!live.current) return
      const chance = chanceOf(found)
      const spot = { fen: mine.fen, uci: mine.uci, left: left - 1, chance, said: null }
      const over = finished(mine.fen) !== null
      const verdict = judgePlay(start, chance, left, over)
      if (verdict === 'slipped') {
        play('wrong')
        setState({ at: 'slipped', ...spot, back: { fen: was, uci: last, left, chance: before, said }, reply: found.pv[0] ? playOn(mine.fen, found.pv[0]) : null })
      } else if (verdict === 'kept') {
        play('done')
        onKept()
        setState({ at: 'kept', mate: over && chance > 99, ...spot })
      } else {
        setState({ at: 'theirs', ...spot })
        await answer(spot, found)
      }
    } catch (e) {
      console.error(e)
      if (live.current) setFailed(true)
    }
  }

  const reply = state.at === 'slipped' ? state.reply : null
  const now = Math.round(state.chance)
  const [mood, title, text] = ((): [Mood, string, string] => {
    switch (state.at) {
      case 'theirs': return ['ok', state.left === PLAY_OUT ? 'Now keep it.' : 'Good.', state.left === PLAY_OUT ? `Five moves against the engine. Stay at ${floor}% or higher.` : 'The engine is thinking…']
      case 'yours': return ['ok', state.said ?? 'Your move.', `${plural(state.left, 'move')} to go. Stay at ${floor}% or higher.`]
      case 'slipped': return ['sad', 'That lets it slip.', `${reply ? `${capital(moveWords(reply.move))} is the problem. ` : ''}Your win chance is down to ${now}%.`]
      case 'kept': return ['win', state.mate ? 'Checkmate!' : 'You kept it!', state.mate ? 'That\'s one way to finish.' : `From ${Math.round(start)}% to ${now}%, against the engine.`]
    }
  })()
  const main = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (state.at === 'slipped' || state.at === 'kept') main.current?.focus({ preventScroll: true }) }, [state.at])

  return (
    <div className="play">
      <div className="play-board">
        <Chance value={state.chance} floor={floor} />
        <Board fen={reply?.fen ?? state.fen} side={side} last={reply?.uci ?? state.uci} tone={state.at === 'kept' ? 'good' : state.at === 'slipped' ? 'bad' : undefined}
          arrows={reply ? [toArrow(reply.uci, ARROW.played)] : []} shake={state.at === 'slipped'} burst={state.at === 'kept' && state.uci ? state.uci.slice(2, 4) : null}
          onMove={state.at === 'yours' && !failed ? onMove : undefined} />
      </div>
      <div className="panel" data-at={`out-${state.at}`}>
        <p className="context">Play it out: {PLAY_OUT - state.left} of {PLAY_OUT} moves.</p>
        <div className="say">
          <Rook key={mood} mood={mood} />
          <div className="bubble" aria-live="polite"><h2>{title}</h2><p>{text}</p></div>
        </div>
        {failed && <p className="problem" role="alert">The chess engine stopped. Your solved position is saved.</p>}
        <div className="acts" data-answered>
          {state.at === 'slipped' && <button ref={main} className="primary" onClick={() => { setState({ at: 'yours', ...state.back }) }}>Take it back</button>}
          <button ref={state.at === 'kept' ? main : undefined} className={state.at === 'kept' || failed ? 'primary go' : 'go'} onClick={onNext}>{next}</button>
        </div>
      </div>
    </div>
  )
}
