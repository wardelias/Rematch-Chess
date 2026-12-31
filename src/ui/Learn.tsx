import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Link } from 'wouter'
import { buildLesson, stepsOf, without, type Branch, type Hard, type Lesson, type Step } from '../core/lesson.ts'
import { levelOf, XP } from '../core/levels.ts'
import { masteryKey } from '../core/mastery.ts'
import { findOpening, gamesIn, type OpeningStats } from '../core/repertoire.ts'
import { EARLY_SIGN } from '../core/report.ts'
import { capital, moveWords } from '../core/words.ts'
import { startEngine } from '../data/engine-browser.ts'
import { endLesson, learnedPositions, loadMastery, saveClean, saveLesson, saveSound } from '../data/mastery.ts'
import { award } from '../data/schedule.ts'
import { ARROW, Board } from './Board.tsx'
import { COLOR, contents, moveNumber, numbered, plural } from './format.ts'
import { usePlay } from './hooks.ts'
import { Xp } from './Level.tsx'
import { useMastery } from './mastery.ts'
import { playOn, still, toArrow } from './moves.ts'
import { usePlayer } from './player.tsx'
import { Rook, type Mood } from './Rook.tsx'
import { play } from './sound.ts'
import { MiniStars } from './Openings.tsx'
import { Mute } from './Train.tsx'

/** Teaches the moves of an opening that the player doesn't play well yet. */
export default function Learn({ set }: { set: string }) {
  const player = usePlayer()
  const { id, coach } = player
  // The opening stays the same while new games come in.
  const found = useRef<OpeningStats | null>(null)
  if (!found.current && coach) found.current = findOpening(coach.history, set)
  const row = found.current
  const [ready, setReady] = useState<{ lesson: Lesson; known: boolean; later: boolean } | null>(null)
  const [looked, setLooked] = useState([0, 1])
  const [failed, setFailed] = useState(false)
  /** Goes up with each new lesson. */
  const [round, setRound] = useState(0)
  const latest = useRef(player)
  latest.current = player
  const enough = row !== null && row.games >= EARLY_SIGN
  useEffect(() => {
    if (!enough || failed) return
    const abort = new AbortController()
    const key = masteryKey(row)
    let close: (() => void) | undefined
    void (async () => {
      try {
        const saved = (await loadMastery(id)).get(key)
        let lesson = saved?.lesson
        if (!lesson) {
          const learned = await learnedPositions(id, row.side)
          const first = (await latest.current.lessons())[key]
          lesson = first && without(first, learned)
          if (!lesson?.branches.length) {
            const games = gamesIn(row, await latest.current.past())
            const engine = await startEngine()
            close = () => engine.close()
            abort.signal.throwIfAborted()
            lesson = await buildLesson(row, games, engine, { habits: latest.current.coach?.habits, learned, signal: abort.signal, onLook: (n, of) => !abort.signal.aborted && setLooked([n, of]) })
          }
          if (abort.signal.aborted) return
          if (lesson.branches.length) lesson = (await saveLesson(id, key, lesson)).lesson!
          else if (lesson.fine) await saveSound(id, key)
        }
        if (!abort.signal.aborted) setReady({ lesson, known: Boolean(saved?.lesson && saved.clean?.length), later: Boolean(saved?.learned) })
      } catch (e) {
        if (abort.signal.aborted) return
        console.error(e)
        setFailed(true)
      } finally { close?.() }
    })()
    return () => { abort.abort(); close?.() }
  }, [enough, failed, id, row, round])

  const next = () => {
    endLesson(id, masteryKey(row!)).then(() => { setReady(null); setLooked([0, 1]); setRound((r) => r + 1) }, (e) => { console.error(e); setFailed(true) })
  }
  const back = `/opening/${set}`
  if (!coach) return <p className="quiet">Loading your openings…</p>
  if (!row || !enough) {
    return <div className="message"><Rook mood="ok" /><h1>No lesson for this one yet</h1><p>{row ? `A lesson needs ${EARLY_SIGN} games with the opening. You have ${row.games}.` : 'You haven\'t played this opening in the last 12 months.'}</p><div className="acts"><Link href={row ? back : '/openings'} className="button primary">Back to {row ? row.name : 'your openings'}</Link></div></div>
  }
  if (failed) return <div className="message"><Rook mood="sad" /><h1>Your lesson couldn't be made</h1><p role="alert">The chess engine stopped. Nothing you've saved is lost.</p><div className="acts"><button className="primary" onClick={() => setFailed(false)}>Try again</button><Link href={back} className="button">Back</Link></div></div>
  if (!ready) {
    return (
      <div className="message"><Rook mood="ok" /><h1>Finding what to teach you…</h1>
        <p>The engine goes through the positions you reach most in your {plural(row.games, 'game')}, and looks for moves that cost you. This can take half a minute.</p>
        <div className="meter" role="progressbar" aria-label="Positions checked" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((100 * looked[0]) / looked[1])}><i style={{ width: `${(100 * looked[0]) / looked[1]}%` }} /></div>
      </div>
    )
  }
  if (!ready.lesson.branches.length) {
    const { fine } = ready.lesson
    return (
      <div className="message"><Rook mood={fine ? 'win' : 'ok'} /><h1>{ready.later ? 'That\'s everything for now' : fine ? 'You already play this well' : 'Nothing to teach here yet'}</h1>
        <p>{fine ? `Rematch checked the positions you reach most. ${fine > 1 ? `In ${fine} of them you play` : 'In one of them you play'} well already, and there's nothing else here that costs you 5 points of win chance or more.` : 'Your games here go different ways early on, so no position comes up often enough to judge.'} New games can bring up new moves to learn.</p>
        <div className="acts"><Link href={back} className="button primary">Back to the opening</Link></div>
      </div>
    )
  }
  return <Practice key={round} row={row} set={set} lesson={ready.lesson} known={ready.known} next={next} />
}

const KIND = { fix: 'Fix', settle: 'Settle', new: 'New' }
type Mode = 'show' | 'memory'
/** Moves shown before the first one to learn, so it's clear how the position comes about. */
const LEAD = 4

function Practice({ row, set, lesson, known, next }: { row: OpeningStats; set: string; lesson: Lesson; known: boolean; next(): void }) {
  const { id } = usePlayer()
  const { side } = row
  const { branches } = lesson
  const boards = useMemo(() => branches.map((b) => { const c = new Chess(); return [c.fen(), ...b.moves.map((m) => { c.move(m.san); return c.fen() })] }), [branches])
  const steps = useMemo(() => stepsOf(lesson), [lesson])
  const from = useCallback((b: number) => Math.max(0, (branches[b]?.steps[0].ply ?? 0) - LEAD), [branches])
  const [mode, setMode] = useState<Mode | null>(null)
  /** The path, and the moves played on it so far. */
  const [[b, at], setSpot] = useState<[number, number]>([0, from(0)])
  const [missed, setMissed] = useState<string[]>([])
  /** The last try that wasn't the lesson's move. */
  const [other, setOther] = useState<{ key: string; san: string | null; fine: boolean } | null>(null)
  const [result, setResult] = useState<{ was: 'learned' | 'remembered' | 'again'; xp: number } | null>(null)
  const branch: Branch | undefined = branches[b]
  const over = !branch
  const step = branch?.steps.find((s) => s.ply === at)
  /** The path is done, and the answer stays on the board for a moment. */
  const rest = Boolean(branch) && at >= branch.moves.length

  useEffect(() => {
    if (!mode || over || step) return
    const t = setTimeout(() => {
      if (rest) return setSpot([b + 1, from(b + 1)])
      play('move')
      setSpot([b, at + 1])
    }, rest ? 1100 : still() ? 200 : 600)
    return () => clearTimeout(t)
  }, [mode, b, at, over, step, rest, from])

  const begin = (m: Mode) => { setMode(m); setSpot([0, from(0)]); setMissed([]); setOther(null); setResult(null) }
  if (!mode) return <Contents row={row} set={set} lesson={lesson} known={known} begin={begin} next={next} />

  const miss = (san: string | null, fine = false) => {
    if (mode === 'memory' && !fine) setMissed((m) => (m.includes(step!.key) ? m : [...m, step!.key]))
    setOther({ key: step!.key, san, fine })
    play(san && !fine ? 'wrong' : 'hint')
  }
  const onMove = (uci: string) => {
    if (uci !== step!.uci) return miss(playOn(boards[b][at], uci)!.move.san, step!.also?.includes(uci))
    const last = step === steps.at(-1)
    play(last ? 'done' : 'move')
    setSpot([b, at + 1])
    setOther(null)
    if (!last || mode === 'show') return
    if (missed.length) { award(id, {}).catch(console.error); return }
    saveClean(id, masteryKey(row)).then(async (was) => {
      const xp = was === 'learned' ? XP.lesson : was === 'remembered' ? XP.remembered : 0
      await award(id, { xp })
      setResult({ was, xp })
    }, console.error)
  }

  if (over && mode === 'memory' && !missed.length) {
    return result ? <Known row={row} set={set} lesson={lesson} {...result} again={() => begin('memory')} next={next} /> : <p className="quiet">Saving…</p>
  }
  const wrong = step && other?.key === step.key ? other : null
  const shown = over ? branches.at(-1)! : branch
  const board = over ? boards.at(-1)! : boards[b]
  const ply = over ? shown.moves.length : at
  const right = step ? playOn(board[at], step.san)!.move : null
  const last = ply ? shown.moves[ply - 1] : null
  const theirs = last && step ? moveWords(playOn(board[at - 1], last.san)!.move) : ''
  const guide = step && (mode === 'show' || wrong)
  const before = !over && at < branch.steps[0].ply
  const [mood, title, text] = ((): [Mood, string, string] => {
    if (over) return mode === 'show' ? ['win', 'That\'s your lesson.', 'Now play these moves from memory. No arrows this time.']
      : ['ok', `${steps.length - missed.length} of ${steps.length} from memory.`, 'Go again. It counts once you get through without a miss.']
    if (rest) return ['win', 'That\'s it.', b + 1 < branches.length ? 'On to the next position.' : 'That was the last one.']
    if (!step) return ['ok', before ? `Position ${b + 1} of ${branches.length}.` : 'Good.', before ? 'You know this part. Watch how it comes about.' : 'The game goes on.']
    if (wrong) {
      return wrong.fine ? ['ok', `${wrong.san} is good too.`, `This lesson teaches ${moveWords(right!)}. Follow the arrow.`]
        : ['sad', !wrong.san ? `It's ${moveWords(right!)}.` : wrong.san === step.instead?.san ? `${wrong.san} is the one to drop.` : `${wrong.san} isn't it.`, `${wrong.san ? `Play ${moveWords(right!)}.` : ''} ${wrong.san === step.instead?.san ? step.instead!.note : ''} Follow the arrow.`.trim().replace(/ {2,}/g, ' ')]
    }
    if (mode === 'show') return ['ok', `${capital(moveWords(right!))}.`, why(step)]
    return ['ok', 'Your move.', theirs ? `They played ${theirs}.` : `You're ${COLOR[side]}.`]
  })()
  const n = step ? steps.indexOf(step) : -1
  return (
    <div className="train">
      <header className="train-head">
        <h1>{row.name}</h1>
        <div className="dots" role="img" aria-label={over ? 'End of the lesson' : `${steps.filter((s, i) => branches.findIndex((x) => x.steps.includes(s)) < b || (n >= 0 && i < n)).length} of ${steps.length} moves done`}>
          {steps.map((s) => {
            const where = branches.findIndex((x) => x.steps.includes(s))
            return <i key={s.key} data-state={missed.includes(s.key) ? 'missed' : where < b || (where === b && s.ply < at) ? 'solved' : s === step ? 'now' : undefined} />
          })}
        </div>
        <Mute />
      </header>
      <div className="play">
        <div className="play-board">
          <Board fen={board[ply]} side={side} last={last?.uci} arrows={guide ? [...(step.instead && mode === 'show' ? [toArrow(step.instead.uci, ARROW.played)] : []), toArrow(step.uci, ARROW.better)] : []} shake={Boolean(wrong?.san && !wrong.fine)} onMove={step ? onMove : undefined} />
        </div>
        <div className="panel">
          <p className="context">{over ? contents(steps) : <>{step ? <span className="badge" data-kind={step.kind}>{KIND[step.kind]}</span> : before && <span className="badge">You know this</span>} {mode === 'show' ? 'With arrows.' : 'From memory.'} {step ? reached(step, shown.hard) : ''}</>}</p>
          <div className="say"><Rook key={mood} mood={mood} /><div className="bubble" aria-live="polite"><h2>{title}</h2><p>{text}</p></div></div>
          <div className="acts">
            {over ? <button autoFocus className="primary go" onClick={() => begin('memory')}>{mode === 'show' ? 'Play it from memory' : 'Go again'}</button>
              : mode === 'memory' && step && !wrong ? <button className="primary" onClick={() => miss(null)}>Show me</button> : null}
            {(over || mode === 'memory') && <button onClick={() => begin('show')}>With arrows</button>}
            {mode === 'show' && !over && <button onClick={() => begin('memory')}>I know this, test me</button>}
          </div>
        </div>
      </div>
    </div>
  )
}

const reached = (s: Step, hard?: Hard) => `You've been here in ${plural(s.games, 'game')}.${hard ? ` You win ${hard.won}% of ${hard.games} games after ${moveNumber(hard.ply + 1)} ${hard.san}, against ${hard.usual}% in this opening.` : ''}`

/** Why this move is in the lesson: what the player did there, and what it cost. */
function why(s: Step): string {
  if (!s.instead) return s.games ? 'The best move the engine finds here.' : 'None of your games got this far. This is the best move the engine finds.'
  const { san, games, cost, note } = s.instead
  return `${note} You played ${san} in ${games} of ${plural(s.games, 'game')}, which costs ${plural(cost, 'point')} of win chance.`
}

/** What the lesson is about, before it starts. */
function Contents({ row, set, lesson, known, begin, next }: { row: OpeningStats; set: string; lesson: Lesson; known: boolean; begin(m: Mode): void; next(): void }) {
  const steps = stepsOf(lesson)
  return (
    <div className="summary">
      <div className="summary-top"><Rook mood="ok" /><div><h1>{known ? `Still know it? ${contents(steps)}` : `${capital(contents(steps))} to learn`}</h1>
        <p>{row.name}, as {COLOR[row.side]}. {lesson.fine > 0 && `You already play ${plural(lesson.fine, 'position')} here well, so ${lesson.fine > 1 ? 'those are' : 'that one is'} left out.`}</p></div></div>
      <div className="acts">
        {known ? <><button className="primary" onClick={() => begin('memory')}>Play it from memory</button><button onClick={next}>Next lesson</button></>
          : <><button className="primary" onClick={() => begin('show')}>Start the lesson</button><Link href={`/opening/${set}`} className="button">Back</Link></>}
      </div>
      <ul className="lesson">
        {lesson.branches.flatMap((b) => b.steps.map((s) => (
          <li key={s.key}>
            <Board small fen={fenBefore(b, s)} side={row.side} arrows={known ? [] : [...(s.instead ? [toArrow(s.instead.uci, ARROW.played)] : []), toArrow(s.uci, ARROW.better)]} />
            <div>
              <p><span className="badge" data-kind={s.kind}>{KIND[s.kind]}</span> <b>Move {Math.floor(s.ply / 2) + 1}{!known && <>: {s.san}{s.instead && ` instead of ${s.instead.san}`}</>}</b></p>
              <p className="basis">{s.instead ? `You played ${s.instead.san} in ${s.instead.games} of ${plural(s.games, 'game')}. It costs ${plural(s.instead.cost, 'point')} of win chance.` : 'None of your games got this far.'}{b.hard && ` You win ${b.hard.won}% of ${b.hard.games} games against ${b.hard.san}.`}{s.games > 0 && s.games < EARLY_SIGN && <em className="early">early sign</em>}</p>
            </div>
          </li>
        )))}
      </ul>
      <p className="basis">{['fix', 'settle', 'new'].filter((k) => steps.some((s) => s.kind === k)).map((k) => ({ fix: 'Fix: a costly move you keep playing.', settle: 'Settle: you\'ve found the right move before, but not every time.', new: 'New: a move you\'ve never played there.' })[k]).join(' ')}</p>
    </div>
  )
}

const fenBefore = (b: Branch, s: Step) => { const c = new Chess(); for (const m of b.moves.slice(0, s.ply)) c.move(m.san); return c.fen() }

function Known({ row, set, lesson, was, xp, again, next }: { row: OpeningStats; set: string; lesson: Lesson; was: 'learned' | 'remembered' | 'again'; xp: number; again(): void; next(): void }) {
  const { id } = usePlayer()
  const saved = usePlay(id)
  const rows = useMemo(() => [row], [row])
  const own = useMastery(rows)?.get(masteryKey(row))
  const levelUp = xp > 0 && saved?.xp !== undefined && levelOf(saved.xp).level > levelOf(saved.xp - xp).level
  useEffect(() => { if (levelUp) play('level') }, [levelUp])
  const text = was === 'learned' ? 'You played every move from memory without a miss. Play it again on another day to show it stuck.'
    : was === 'remembered' ? 'You still know it on another day. That\'s how it sticks.' : 'Still no misses. Try it in a real game.'
  return (
    <div className="summary">
      <div className="summary-top"><Rook mood="win" /><div><h1>{was === 'learned' ? 'Lesson learned!' : was === 'remembered' ? 'It stuck!' : 'You know this one'}</h1><p>{text}</p></div></div>
      <div className="earned">
        {own && <p><MiniStars stars={own.stars} /> <span>{row.name}, level {own.level}</span></p>}
        {xp > 0 && <p><strong>+{xp} XP</strong>{levelUp && <span className="badge" data-status="improving">Level up!</span>}</p>}
        {saved && <Xp xp={saved.xp ?? 0} />}
      </div>
      <div className="acts">
        <button className="primary" onClick={next}>Next lesson</button>
        <Link href={`/opening/${set}`} className="button">Back to the opening</Link>
        <button onClick={again}>Play it again</button>
      </div>
      <h2>What to play from now on</h2>
      <ul className="learned">
        {lesson.branches.map((b) => <li key={b.steps[0].key}>{/* A space that doesn't break ties each number to its move, so this gives one word per move. */ numbered(b.moves.map((m) => m.san)).split(' ').map((w, i) => <span key={i}>{b.steps.some((s) => s.ply === i) ? <b>{w}</b> : w} </span>)}</li>)}
      </ul>
    </div>
  )
}
