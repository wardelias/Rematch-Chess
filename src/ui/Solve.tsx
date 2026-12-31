import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Link } from 'wouter'
import { LOST_CAUSE, RESCUED, RIGHT } from '../core/accept.ts'
import type { BossKey } from '../core/bosses.ts'
import { wordsFor } from '../core/coach.ts'
import type { Outcome, Progress } from '../core/review.ts'
import { autoStep, type Step } from '../core/steps.ts'
import type { Puzzle } from '../core/training.ts'
import type { UciEngine } from '../core/uci.ts'
import { ARROW, Board, type BoardArrow } from './Board.tsx'
import { Chance } from './Chance.tsx'
import { opponentName, plural, seconds, shortDate } from './format.ts'
import { BOSS, Monster, OUCH, TAUNT } from './Monster.tsx'
import { finished, makeJudge, playOn, still, toArrow, told, wait, type Played } from './moves.ts'
import { canPlayOut, PlayOut } from './PlayOut.tsx'
import { usePlayer } from './player.tsx'
import { Rook, type Mood } from './Rook.tsx'
import { play } from './sound.ts'
import { Tick } from './Tick.tsx'
import { capital, moveWords, PIECE_NAME, replyWords, TEASE } from '../core/words.ts'

/** Wrong tries before "Show me" appears. */
const TRIES = 2

/** The opponent's move that led to the position, so it can be played on the board first. */
export interface Lead { fen: string; uci: string }

interface Frame { stage: 0 | 1 | 2; fen: string; last: string | null; tone?: 'good' | 'bad'; arrows: BoardArrow[]; chance: number; ms: number }
const STAGES = ['You played', 'Why it failed', 'Better move']
const PRAISE = ['Yes!', 'Got it!', 'Nice find!', 'That\'s it!', 'Sharp!']

/** One position to solve: find the move, see the reply when it's wrong, look back when it's done. */
export function Solve({ puzzle, lead, getEngine, onAnswer, onKept, onNext, next = 'Next', inline, boss, combo = 0 }: {
  puzzle: Puzzle; lead: Lead | null; getEngine(): Promise<UciEngine>; onAnswer(o: Outcome): Promise<Progress>; onNext(): void; next?: string
  /** The position was played out and the advantage kept. */
  onKept?(): void
  /** The boss this position belongs to, and how many of its positions are left. */
  boss?: { key: BossKey; left: number }
  /** First-try answers in a row before this one. Raises the pitch of a right answer. */
  combo?: number
  /** Part of a longer page, not a screen of its own. */
  inline?: boolean
}) {
  const { mistake: m, game, habit, times } = puzzle
  const player = usePlayer()
  const words = habit ? wordsFor(habit, player.words) : null
  const [step, setStep] = useState<Step>({ at: lead && !still() ? 'intro' : 'ask' })
  const [hint, setHint] = useState(0)
  const [tries, setTries] = useState(0)
  const [saved, setSaved] = useState<Progress | null>(null)
  const [failed, setFailed] = useState(false)
  const helped = useRef(false)
  const [out, setOut] = useState<Played | null>(null)
  const judge = useMemo(() => makeJudge(puzzle, getEngine), [puzzle, getEngine])

  // Look deeper than the report did while the player thinks. Habits have had an even deeper look already.
  const [best, setBest] = useState(m.bestUci)
  useEffect(() => {
    if (habit || inline) return
    let live = true
    void (async () => {
      try {
        const top = await judge.top()
        // Once a hint has pointed somewhere, stick with that move.
        if (live && top.pv.length && !helped.current) setBest(top.pv[0])
        if ((await judge.cost()) < RIGHT && live) setStep((s) => (s.at === 'ask' ? { at: 'unclear' } : s))
      } catch (e) {
        console.error(e)
        if (live) setFailed(true)
      }
    })()
    return () => { live = false }
  }, [judge, habit, inline])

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

  useEffect(() => {
    const next = autoStep(step)
    if (!next) return
    const t = setTimeout(() => {
      setStep(next)
      if (next.at === 'ask' || (next.at === 'recap' && recap[next.frame].last)) play('move')
    }, step.at === 'recap' ? recap[step.frame].ms : 650)
    return () => clearTimeout(t)
  }, [step, recap])

  const lookBack = (stage?: number) => {
    const of = recap.map((f, i) => (stage === undefined || f.stage === stage ? i : -1)).filter((i) => i >= 0)
    const uci = step.at === 'right' || step.at === 'recap' ? step.uci : best
    setStep({ at: 'recap', uci, frame: still() && stage !== undefined ? of.at(-1)! : of[0], until: still() && stage === undefined ? of[0] : of.at(-1)! })
  }

  const finish = (uci: string, chance: number, shown: boolean) => {
    if (shown) play('move')
    else play('right', Math.min(combo, 7))
    setStep({ at: 'right', uci, chance, shown })
    onAnswer(shown ? 'shown' : helped.current ? 'helped' : 'clean').then(setSaved, console.error)
  }

  const onMove = useCallback(async (uci: string) => {
    play('move')
    setStep({ at: 'checking', uci })
    // Long enough to see your own move land before the answer comes.
    const seen = wait(still() ? 0 : 600)
    try {
      const { answer, chance, reply } = uci === best ? { answer: 'right' as const, chance: m.before, reply: null } : await judge.judge(uci)
      if (answer === 'right') { await wait(still() ? 0 : 250); return finish(uci, chance, false) }
      await seen
      const close = answer === 'close'
      if (!close) helped.current = true
      setTries((n) => n + 1)
      play(close ? 'move' : 'wrong')
      setStep({ at: 'wrong', uci, reply, chance, close })
    } catch (e) {
      console.error(e)
      setFailed(true)
      setStep({ at: 'ask' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, best, judge])

  const giveHint = () => {
    helped.current = true
    play('hint')
    setHint(hint + 1)
  }

  const answered = step.at === 'right' || step.at === 'recap'
  const frame = step.at === 'recap' ? recap[step.frame] : null
  const tried = step.at === 'checking' || step.at === 'wrong' || step.at === 'right' ? playOn(m.fen, step.uci)! : null
  const reply = step.at === 'wrong' && step.reply ? playOn(tried!.fen, step.reply) : null

  const goOn = step.at === 'right' && !step.shown && !inline && canPlayOut(step.chance) && !finished(tried!.fen)

  // The number would give away how good the position is, so it only shows once a move has been judged.
  const hidden = !tries && !answered
  const chance = Math.round(frame ? frame.chance : step.at === 'wrong' || step.at === 'right' ? step.chance : m.before)
  const view = frame ?? (reply ? { fen: reply.fen, last: reply.uci, tone: 'bad' as const, arrows: [toArrow(reply.uci, ARROW.played)] }
    : tried ? { fen: tried.fen, last: tried.uci, tone: step.at === 'right' ? 'good' as const : undefined, arrows: [] }
      : step.at === 'intro' ? { fen: lead!.fen, last: null, arrows: [] }
        : { fen: m.fen, last: lead?.uci ?? null, arrows: [] })

  const you = `You're ${m.side === 'w' ? 'White' : 'Black'}.`
  const lost = m.before < LOST_CAUSE
  const [mood, title, text] = ((): [Mood, string, string] => {
    switch (step.at) {
      case 'intro':
      case 'ask': {
        const piece = PIECE_NAME[new Chess(m.fen).get(best.slice(0, 2) as 'a1')?.type ?? 'p']
        if (hint > 1) return ['ok', `Move your ${piece} there.`, 'From one glowing square to the other.']
        if (hint) return ['ok', `Use your ${piece}.`, words?.hint ?? 'Where does it do the most good?']
        if (tries) return ['ok', 'Go again.', habit ? `${you} There's a better move.` : `${TEASE[m.kind]}${m.spent !== null ? `, after ${seconds(m.spent)}` : ''}.`]
        if (words) return ['ok', 'Find a better move.', `${you} ${words.question}`]
        if (lost) return ['ok', 'Save what you can.', `${you} It's not looking great. What hurts least?`]
        return ['ok', inline ? 'Can you find the better move?' : 'Find a better move.', times > 1 ? `${you} You've slipped here in ${plural(times, 'game')}.` : boss ? `${you} ${TAUNT[m.ply % TAUNT.length]}` : you]
      }
      case 'checking': return ['ok', `${capital(moveWords(tried!.move))}…`, 'Let\'s see the reply.']
      case 'wrong': {
        if (step.close) return ['ok', 'Good, not the best.', `You'd have a ${chance}% win chance. There's something stronger.`]
        const now = `Your win chance is now ${chance}%.`
        return ['sad', `${boss ? 'Ha! ' : ''}${reply ? replyWords(reply.move) : 'Not that one.'}`, step.uci === m.uci ? `Same move as in the game. ${now}` : now]
      }
      case 'right': {
        const after = step.chance < RESCUED ? (lost ? 'Still in the fight.' : 'That holds on.') : words ? words.tip : 'Game rescued.'
        if (step.shown) return ['ok', `It was ${moveWords(tried!.move)}.`, saved?.solved ? 'You\'ve solved this one before.' : 'This one comes back tomorrow.']
        const cheer = boss ? OUCH[m.ply % OUCH.length] : PRAISE[m.ply % PRAISE.length]
        return ['win', `${cheer} ${capital(moveWords(tried!.move))}.`, boss && !boss.left ? `${BOSS[boss.key].name} is beaten!` : step.uci === best ? after : `That works too. ${after}`]
      }
      case 'unclear': return ['ok', 'Skip this one.', 'A deeper look says your move was about as good as any.']
      case 'recap': {
        if (frame!.stage === 0) return ['ok', `${told(playOn(m.fen, m.uci)!.move)}.`, habit ? `${habit.times} of ${habit.visits} times.` : m.spent !== null ? `It took you ${seconds(m.spent)}.` : 'This is where it turned.']
        if (frame!.stage === 1) return ['sad', 'Here\'s why it failed.', words?.explanation ?? m.note]
        const other = step.uci !== best ? 'Your move works too, but this is the strongest.' : `It keeps your win chance at ${Math.round(m.before)}%.`
        return ['win', `Better: ${moveWords(playOn(m.fen, best)!.move)}.`, other]
      }
    }
  })()

  const nextButton = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (answered) nextButton.current?.focus({ preventScroll: true }) }, [answered])

  if (out && step.at === 'right') {
    return <PlayOut fen={out.fen} uci={out.uci} side={m.side} start={step.chance} getEngine={getEngine} onKept={() => onKept?.()} onNext={onNext} next={next} />
  }
  return (
    <div className="play" data-inline={inline || undefined}>
      <div className="play-board">
        <Chance value={hidden ? null : chance} from={step.at === 'right' ? m.after : m.before} />
        <Board fen={view.fen} side={m.side} last={view.last} tone={view.tone} arrows={view.arrows}
          hints={step.at === 'ask' ? [best.slice(0, 2), best.slice(2, 4)].slice(0, hint) : []}
          shake={step.at === 'wrong' && !step.close} burst={step.at === 'right' && !step.shown ? step.uci.slice(2, 4) : null}
          onMove={step.at === 'ask' ? onMove : undefined} />
      </div>
      <div className="panel" data-at={step.at}>
        <p className="context">
          {habit
            ? <>{habit.opening}, move {Math.ceil(m.ply / 2)}. {answered && <a href={habit.seen.at(-1)!.url} target="_blank" rel="noreferrer">Last game on chess.com</a>}</>
            : <>Move {Math.ceil(m.ply / 2)} against {opponentName(game!)}, {shortDate(game!.endTime)}. {answered && <Link href={`/game/${game!.id}/${m.ply}`}>See the full game</Link>}</>}
        </p>
        <div className="say" data-long={text.length > 60 || undefined}>
          {boss ? <Monster key={mood} boss={boss.key} state={mood === 'win' ? (boss.left ? 'hurt' : 'beaten') : mood === 'sad' ? 'gloat' : undefined} /> : <Rook key={mood} mood={mood} />}
          <div className="bubble" aria-live="polite"><h2>{title}</h2><p>{text}</p></div>
        </div>
        {failed && <p className="problem" role="alert">The chess engine stopped, so only the best move can be checked. Refresh to restart it.</p>}
        <div className="acts" data-answered={answered || undefined}>
          {step.at === 'recap' && (
            <div className="stages" role="group" aria-label="Replay on the board">
              {STAGES.map((s, i) => <button key={s} aria-pressed={frame?.stage === i} data-kind={i === 2 ? 'good' : 'bad'} onClick={() => lookBack(i)}>{s}</button>)}
            </div>
          )}
          {step.at === 'right' && <button onClick={() => lookBack()}>What happened?</button>}
          {goOn && <button onClick={() => { play('move'); setOut(tried) }}>Play it out</button>}
          {step.at === 'wrong' && <button className="primary" onClick={() => setStep({ at: 'ask' })}>Try again</button>}
          {(step.at === 'ask' || step.at === 'intro') && hint < 2 && <button className="primary" onClick={giveHint}>{hint ? 'Bigger hint' : 'Hint'}</button>}
          {(step.at === 'ask' || step.at === 'wrong') && tries >= TRIES && <button onClick={() => finish(best, m.before, true)}>Show me</button>}
          {step.at === 'unclear' && <button className="primary" onClick={() => { void onAnswer('skipped'); onNext() }}>{next}</button>}
          {answered && <button ref={nextButton} className="primary go" onClick={onNext}>{next}</button>}
        </div>
        {answered && saved?.solved && <p className="context back"><Tick /> Saved as solved. <Link href="/solved">See all</Link></p>}
      </div>
    </div>
  )
}
