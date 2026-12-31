import { useCallback, useMemo, useRef, useState } from 'react'
import { Link } from 'wouter'
import { wordsFor } from '../core/coach.ts'
import { beforeAfter, trackHabits, type Habit, type HabitStatus, type Tracked, type Visit } from '../core/habits.ts'
import { XP } from '../core/levels.ts'
import { EARLY_SIGN } from '../core/report.ts'
import { habitSet } from '../core/training.ts'
import { updatePlay } from '../data/schedule.ts'
import { ARROW, Board } from './Board.tsx'
import { plural, shortDate, TIME_CLASSES } from './format.ts'
import type { Training } from './hooks.ts'
import { toArrow } from './moves.ts'
import { usePlayer } from './player.tsx'
import { Rook } from './Rook.tsx'
import { play } from './sound.ts'
import { Tick } from './Tick.tsx'

/** With this many games, having no repeated mistake means something. */
const MANY = 200
/** Habits on their way out that are worth showing. */
const LEAVING = 2
/** Real games listed on a card, newest last. */
const GAMES = 8

const STATUS: Record<HabitStatus, string> = { unseen: 'Not seen yet', still: 'Still there', improving: 'Improving', broken: 'Broken' }

export function Habits({ training }: { training: Training | null }) {
  const { coach, sample, words, writing } = usePlayer()
  const solved = useCallback((h: Habit) => Boolean(training?.progress.get(h.key)?.solved), [training])
  const { now, leaving } = useMemo(() => trackHabits(coach?.habits ?? [], training?.followed ?? new Map(), solved), [coach, training, solved])
  if (!coach?.scanned.games) return null
  const { checking, scanned } = coach
  const classes = scanned.classes.map((c) => TIME_CLASSES.find((t) => t.key === c)!.label)
  const gone = leaving.filter((t, i) => t.trained || i < LEAVING)
  const left = now.filter((t) => !solved(t.habit)).length
  return (
    <>
      <section>
        <h2>Moves you keep repeating</h2>
        <p className="lead">{classes.join(' and ')}, last 12 months, {plural(scanned.games, 'game')}.{left < now.length && <> <b>{now.length - left} of {now.length} solved.</b></>}</p>
        {checking && !sample && <p className="basis" role="status">{checking.total ? `Checking your repeated moves with the engine: ${checking.done} of ${checking.total}.` : 'Looking for moves you repeat…'}</p>}
        {now.length > 0 ? (
          <>
            {writing ? <p className="basis" role="status" data-by="ai">Claude is writing your coaching. This takes about half a minute.</p>
              : now.some((t) => wordsFor(t.habit, words).ai) && <p className="basis" data-by="ai">Claude wrote the words, here and in training. The moves and numbers come from Stockfish and your games.</p>}
            <ul className="cards">{now.map((t) => <HabitCard key={t.habit.id} tracked={t} solved={solved(t.habit)} />)}</ul>
            {left > 0 && <Link href="/train/habits" className="button wide">{left === 1 ? 'Fix this habit' : `Fix ${left === now.length ? `all ${left}` : `the other ${left}`}`}</Link>}
          </>
        ) : !checking && <p className="basis">No costly move that you've repeated three times or more{scanned.games < MANY ? ' yet' : '. That\'s rare, and good'}.</p>}
      </section>
      {gone.length > 0 && (
        <section>
          <h2>Habits you're leaving behind</h2>
          <p className="lead">You've been finding better moves here in real games.</p>
          <ul className="cards">{gone.map((t) => <HabitCard key={t.habit.id} tracked={t} solved={solved(t.habit)} />)}</ul>
        </section>
      )}
    </>
  )
}

function HabitCard({ tracked: { habit: h, status, since }, solved }: { tracked: Tracked; solved: boolean }) {
  const { title } = wordsFor(h, usePlayer().words)
  const count = beforeAfter(h, since)
  return (
    <li className="card habit" data-status={status ?? undefined}>
      <Board small fen={h.mistake.fen} side={h.mistake.side} arrows={[toArrow(h.mistake.uci, ARROW.played), toArrow(h.mistake.bestUci, ARROW.better)]} />
      <div>
        <h3><Link href={`/train/${habitSet(h)}`}>{title}</Link></h3>
        {title !== h.opening && <p className="where">{h.opening}</p>}
        <p>You play <b>{h.mistake.san}</b>. Stronger: <b>{h.mistake.bestSan}</b></p>
        <p>
          {solved && <><span className="badge" data-status="broken"><Tick /> Solved</span>{' '}</>}
          {status ? !(solved && status === 'unseen') && <span className="badge" data-status={status}>{STATUS[status]}</span> : <em data-tone="bad">{h.times} of {h.visits} times</em>}
          {h.times < EARLY_SIGN && !status && <span className="early">early sign</span>}
        </p>
      </div>
      {status && (
        <div className="track">
          <dl>
            <div><dt>Before</dt><dd><b>{count.before.times} of {count.before.visits}</b> times {h.mistake.san}</dd></div>
            <div><dt>Since {shortDate(since)}</dt><dd>{count.after.visits ? <><b>{count.after.times} of {count.after.visits}</b> times {h.mistake.san}</> : 'No real game has got here yet'}</dd></div>
          </dl>
          <RealGames seen={h.seen} since={since} />
        </div>
      )}
    </li>
  )
}

/** What was played in the latest real games that got there. Each one opens on chess.com. */
function RealGames({ seen, since }: { seen: Visit[]; since: number }) {
  const last = [...seen].sort((a, b) => a.endTime - b.endTime).slice(-GAMES)
  return (
    <ul className="real" aria-label="Your last real games from here">
      {last.map((v, i) => (
        <li key={v.id} data-first={v.endTime > since && !(last[i - 1]?.endTime > since) && i > 0 ? '' : undefined}>
          <a href={v.url} target="_blank" rel="noreferrer" data-good={v.good || undefined} aria-label={`${shortDate(v.endTime)}: ${v.san}, ${v.good ? 'a good move' : 'not the best'}. Open on chess.com.`} title={shortDate(v.endTime)}>{v.san}</a>
        </li>
      ))}
    </ul>
  )
}

/** Shows up once for each habit that training got rid of. */
export function Cheer({ training }: { training: Training }) {
  const { id, coach } = usePlayer()
  const seen = useRef(new Set(training.play.cheered))
  const [, redraw] = useState(0)
  const found = trackHabits(coach?.habits ?? [], training.followed).leaving.find((t) => t.trained && t.status === 'broken' && !seen.current.has(t.habit.id))
  if (!found) return null
  const { habit: h, since } = found
  const { before, after } = beforeAfter(h, since)
  const thanks = () => {
    play('done')
    seen.current.add(h.id)
    redraw((n) => n + 1)
    void updatePlay(id, (p) => ({ cheered: [...new Set([...(p.cheered ?? []), h.id])], xp: (p.xp ?? 0) + XP.habit })).catch(console.error)
  }
  return (
    <div className="cheer" role="status">
      <span className="confetti" aria-hidden="true">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ '--at': `${(i * 37) % 100}%`, '--wait': `${(i % 5) * 0.12}s` } as React.CSSProperties} />)}</span>
      <Rook mood="win" />
      <div>
        <h2>Habit broken!</h2>
        <p>You found a better move than <b>{h.mistake.san}</b> in your last 3 real games that got there. It was {before.times} of {before.visits} times before training, and {after.times} of {after.visits} since.</p>
        <button onClick={thanks}>Nice! +{XP.habit} XP</button>
      </div>
    </div>
  )
}
