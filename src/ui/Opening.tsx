import { useMemo, useState } from 'react'
import { Link } from 'wouter'
import { findOpening, gamesIn, lineKey, openingBranches, openingHabits, openingPicture, openingSet, openingTrend, OTHER_LINES, type OpeningPicture, type OpeningStats } from '../core/repertoire.ts'
import { openingFamily } from '../core/openings.ts'
import { EARLY_SIGN } from '../core/report.ts'
import type { Puzzle } from '../core/training.ts'
import { openingTrouble } from '../core/trouble.ts'
import { ARROW, Board } from './Board.tsx'
import { stepsOf, taughtIn } from '../core/lesson.ts'
import { LASTED, lessonsDone, masteryKey, stepsAt, WINS } from '../core/mastery.ts'
import { useMastery, usePast, type OpeningMastery } from './mastery.ts'
import { Tree } from './Tree.tsx'
import { COLOR, contents, numbered, opponentName, plural, shortDate } from './format.ts'
import { GameCard } from './Games.tsx'
import { useLine, useTraining, type Training } from './hooks.ts'
import { playOn, toArrow, told } from './moves.ts'
import { MiniStars, OpeningBoard, OpeningRow, Results, share, VERDICT } from './Openings.tsx'
import { usePlayer } from './player.tsx'
import { Rook } from './Rook.tsx'
import { Tick } from './Tick.tsx'
import { betterWords } from './Review.tsx'

const GAMES = 6
const BRANCHES = 6

/** One opening: how it goes, where it goes wrong, and what to do about it. */
export default function Opening({ set }: { set: string }) {
  const { id, games, coach, timeClass, sample } = usePlayer()
  const training = useTraining(id)
  const row = useMemo(() => findOpening(coach?.history ?? [], set), [coach, set])
  const spots = useMemo(() => (row ? openingTrouble(row, coach?.habits ?? [], games ?? []) : []), [row, coach, games])
  const mine = useMemo(() => (row ? gamesIn(row, games ?? []) : []), [row, games])
  const branches = useMemo(() => (row ? openingBranches(coach!.history, row) : []), [row, coach])
  const trend = useMemo(() => row && openingTrend(coach!.history, row), [row, coach])
  const past = usePast()
  const inside = useMemo(() => (row && past ? gamesIn(row, past) : []), [row, past])
  const known = useMemo(() => (row ? [row, ...branches.filter((b) => b.name !== OTHER_LINES)] : []), [row, branches])
  const mastery = useMastery(known)
  const own = mastery && row ? mastery.get(masteryKey(row))?.saved : undefined
  const taught = useMemo(() => ({ ...own?.taught, ...(own?.lesson && taughtIn(own.lesson)) }), [own])
  const [shown, setShown] = useState(GAMES)
  const [all, setAll] = useState(false)
  if (!coach) return <p className="quiet">Loading your openings…</p>
  if (!row) return <p className="quiet">You haven't played this opening in the last 12 months. <Link href="/openings">All openings</Link></p>
  const picture = openingPicture(row, games ?? [])
  const family = openingFamily(row.name)
  const parent = family === row.name ? null : { ...row, name: family }
  const line = coach.lines?.[lineKey(row)]
  // Results count every scanned time control, but only the chosen one is analysed move by move.
  const others = gamesIn(row, coach.history).filter((g) => g.timeClass !== timeClass)
  const other = others[0]?.timeClass
  const rest = others.length > picture.games ? ` ${others.length} of the ${row.games} are ${other} games, ${sample ? 'which the sample leaves out.' : `so pick ${other} on the Coach page to have those analysed too.`}` : ''
  return (
    <>
      <p className="crumb">{parent ? <Link href={`/opening/${openingSet(parent)}`}>{family}</Link> : <Link href="/openings">All openings</Link>}</p>
      <div className="opening-top">
        <OpeningBoard row={row} />
        <div>
          <h1>{row.name}</h1>
          <p className="basis">As {COLOR[row.side]}{line && <>. Usually {numbered(line.split(' '))}</>}</p>
        </div>
        <div className="opening-score">
          <p><strong>{share(row.win, row)} won</strong> <span className="badge" data-verdict={row.verdict}>{VERDICT[row.verdict]}</span></p>
          <Results row={row} />
          <p className="basis">{row.win} won, {row.draw} drawn, {row.loss} lost</p>
          {trend && <p className="basis">Last 3 months: <b>{share(trend.now.win, trend.now)} won</b> of {trend.now.games} games. The 3 before: {share(trend.before.win, trend.before)} of {trend.before.games}.</p>}
        </div>
      </div>
      <Advice row={row} picture={picture} habits={openingHabits(row, coach.habits).length} timeClass={timeClass} rest={rest} />
      {mastery && row.verdict !== 'early' && <Goals set={set} m={mastery.get(masteryKey(row))!} sample={sample} />}
      {inside.length > 1 && <Tree side={row.side} games={inside} habits={coach.habits} taught={taught} />}
      {spots.length > 0 && <Trouble set={set} spots={spots} training={training} more={openingHabits(row, coach.habits).length > spots.length} />}
      {branches.length > 0 && (
        <section>
          <h2>Variations</h2>
          <p className="lead">How often you win in each one.</p>
          <ul className="rows">
            {(all ? branches : branches.slice(0, BRANCHES)).map((b) => <li key={b.name}><OpeningRow row={b} label={b.name.split(': ')[1] ?? b.name} plain={b.name === OTHER_LINES} learned={mastery?.get(masteryKey(b))?.stars[0]} /></li>)}
          </ul>
          {branches.length > BRANCHES && !all && <button className="wide" onClick={() => setAll(true)}>Show {branches.length - BRANCHES} more</button>}
        </section>
      )}
      {picture.losses >= 3 && <Decided picture={picture} />}
      {mine.length > 0 && (
        <section>
          <h2>Your games</h2>
          <p className="lead">The {plural(mine.length, `analysed ${timeClass} game`)} with this opening.</p>
          <ul className="cards">{mine.slice(0, shown).map((g) => <li key={g.id}><GameCard game={g} training={training} /></li>)}</ul>
          {mine.length > shown && <button className="wide" onClick={() => setShown(shown + 12)}>Show {Math.min(12, mine.length - shown)} more</button>}
        </section>
      )}
    </>
  )
}

/** What to do with this opening, from the results and what the engine saw. */
function Advice({ row, picture: p, habits, timeClass, rest }: { row: OpeningStats; picture: OpeningPicture; habits: number; timeClass: string; rest: string }) {
  const seen = plural(p.games, `analysed ${timeClass} game`)
  const [title, text] = row.verdict === 'early' ? ['Too early to tell', `With fewer than ${EARLY_SIGN} games, these results could be luck.`]
    : p.standing === null ? [row.verdict === 'keep' ? 'This one works for you' : row.verdict === 'fix' ? 'This one costs you points' : 'You hold your own here',
      `${p.games ? `Only ${seen} so far, too few to say why.` : 'None of these games is analysed yet, so Rematch can\'t say why.'}${rest}`]
      : p.standing === 'behind' ? ['The trouble starts early', `After 10 moves you're usually worse, over ${seen}. The better moves below fix that.`]
        : row.verdict === 'keep' ? ['Keep playing it', `It wins you points, and after 10 moves you're ${p.standing === 'ahead' ? 'usually better' : 'about level'}, over ${seen}.`]
          : ['You lose the points later', `After 10 moves you're ${p.standing === 'ahead' ? 'usually better' : 'about level'}, over ${seen}.${p.losses >= EARLY_SIGN ? ` Only ${p.decided.opening} of ${p.losses} losses were decided in the opening.` : ''}`]
  return (
    <div className="hero advice"><Rook mood={row.verdict === 'keep' ? 'win' : 'ok'} />
      <div><h2>{title}</h2><p className="lead">{text}{habits > 0 && ` You ${row.verdict === 'keep' || p.standing !== 'behind' ? 'still ' : ''}repeat ${plural(habits, 'mistake')} here, and ${habits > 1 ? 'those are' : 'that\'s'} quick to fix.`}</p></div></div>
  )
}

/** The positions where it goes wrong, on the board. */
function Trouble({ set, spots, training, more }: { set: string; spots: Puzzle[]; training: Training | null; more: boolean }) {
  const [index, setIndex] = useState(0)
  const { view, tone, start, stop } = useLine()
  const spot = spots[Math.min(index, spots.length - 1)]
  const { mistake: m, habit, game } = spot
  const solved = (p: Puzzle) => Boolean(training?.progress.get(p.key)?.solved)
  const left = spots.filter((p) => !solved(p)).length
  const [title, text] = view
    ? [view.step ? `${told(view.step.move, view.step.move.color === m.side ? 'You' : 'They')}.` : tone === 'better' ? 'The better line.' : 'What happens now.', `Move ${view.index} of ${view.total}.`]
    : [`${told(playOn(m.fen, m.uci)!.move)}.`, `${m.note} ${betterWords(m)}`]
  return (
    <section>
      <h2>Where it goes wrong</h2>
      <p className="lead">{more && `The ${spots.length} mistakes that cost you most. `}Red is what you played, green is better.{left < spots.length && <> <b>{left ? `${spots.length - left} of ${spots.length} solved.` : `All ${spots.length > 1 ? spots.length : ''} solved.`}</b></>}</p>
      <div className="play" data-inline>
        <div className="play-board">
          <Board side={m.side} fen={view?.fen ?? m.fen} last={view?.last} tone={view ? (tone === 'better' ? 'good' : 'bad') : undefined}
            arrows={view?.arrows ?? [toArrow(m.uci, ARROW.played), toArrow(m.bestUci, ARROW.better)]} />
        </div>
        <div className="panel">
          <p className="context">{habit ? `Repeated mistake: ${habit.times} of ${habit.visits} times.` : `Move ${Math.ceil(m.ply / 2)} against ${opponentName(game!)}, ${shortDate(game!.endTime)}${spot.times > 1 ? `, and in ${plural(spot.times - 1, 'other game')}` : ''}.`}</p>
          <div className="say"><Rook mood={view && tone === 'better' ? 'win' : 'ok'} /><div className="bubble" aria-live="polite"><h2>{title}</h2><p>{text}</p></div></div>
          <div className="acts">
            <button onClick={() => (view && !view.done ? stop() : start(m.fen, m.better, 'better'))}>{view && !view.done ? 'Stop' : 'Play the better line'}</button>
            <Link href={`/train/${set}`} className={`button ${left ? 'primary' : ''}`}>{!left ? 'Practise again' : left < spots.length ? `Drill the other ${left}` : left > 1 ? `Drill these ${left}` : 'Drill it'}</Link>
          </div>
          {spots.length > 1 && (
            <ul className="replays spots">
              {spots.map((s, i) => (
                <li key={s.key}><button aria-pressed={s === spot} onClick={() => { stop(); setIndex(i) }} aria-label={`Trouble spot ${i + 1}: move ${Math.ceil(s.mistake.ply / 2)}${solved(s) ? ', solved' : ''}`}>
                  <Board small fen={s.mistake.fen} side={s.mistake.side} arrows={[toArrow(s.mistake.uci, ARROW.played)]} /><span data-state={solved(s) ? 'solved' : undefined}>{solved(s) && <Tick />} Move {Math.ceil(s.mistake.ply / 2)}</span>
                </button></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

/** What's left to do for each of the three stars. Finished goals stay. */
function Goals({ set, m, sample }: { set: string; m: OpeningMastery; sample: boolean }) {
  const [learned, fixed, won] = m.stars
  const { lesson, clean } = m.saved
  const count = lessonsDone(m.saved)
  const from = stepsAt(m.level)
  return (
    <section className="mastery" aria-label="Opening mastery">
      <div className="mastery-top">
        <MiniStars stars={m.stars} />
        <div>
          <h2>Mastery level {m.level}</h2>
          <div className="meter"><i style={{ width: `${(100 * (m.steps - from)) / (m.next - from)}%` }} /></div>
          <p className="basis">{plural(m.next - m.steps, 'step')} to level {m.level + 1}. A learned lesson, a lesson you still know on another day, a solved mistake and each of your first {WINS} real wins after it are one step.</p>
        </div>
      </div>
      <ol className="goals">
        <li data-done={learned || undefined}>
          <div><b>{learned && <Tick />} {learned ? (count ? `${plural(count, 'lesson')} learned` : 'Nothing to fix here') : 'Learn better moves'}</b>
            <p>{lesson ? `${clean?.length ? 'Learned' : 'Next'}: ${contents(stepsOf(lesson))}.` : learned ? 'Check your newest games for more to learn.' : 'Only what you don\'t play well yet, from your own games.'}</p></div>
          <Link href={`/learn/${set}`} className={`button ${learned && (!lesson || clean?.length) ? '' : 'primary'}`}>{lesson && clean?.length ? 'Practise' : learned ? 'Next lesson' : 'Learn'}</Link>
        </li>
        <li data-done={fixed || undefined}>
          <div><b>{fixed && <Tick />} {fixed ? 'Mistakes fixed' : 'Fix your mistakes'}</b>
            <p>{m.spots ? `${m.solved} of ${m.spots} solved.` : m.sound ? 'None found in your analysed games.' : fixed ? 'You solved every one that came up.' : 'None found so far. Rematch is still looking.'}</p></div>
          {m.solved < m.spots && <Link href={`/train/${set}`} className="button">Drill</Link>}
        </li>
        <li data-done={won || undefined}>
          <div><b>{won && <Tick />} {won ? 'Winning with it' : 'Win with it'}</b>
            <p>{sample ? `Win ${WINS} real games after your lesson without slipping on its moves. The sample player gets no new games.` : won ? `${plural(m.wins, 'real game')} won without slipping on your lesson's moves.` : learned ? `${m.wins} of ${WINS} real wins without slipping on your lesson's moves. Games under ${LASTED} moves don't count.` : `Learn the moves, then win ${WINS} real games without slipping on them.`}</p></div>
        </li>
      </ol>
    </section>
  )
}

const PHASE = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' }

function Decided({ picture: p }: { picture: OpeningPicture }) {
  return (
    <section>
      <h2>Where your losses are decided{p.losses < EARLY_SIGN && <span className="early">early sign</span>}</h2>
      <p className="lead">The move that turned the game, in {plural(p.losses, 'analysed loss', 'analysed losses')}.</p>
      <ul className="rows decided">
        {(['opening', 'middlegame', 'endgame'] as const).map((k) => (
          <li key={k} className="row"><b>{PHASE[k]}</b><span className="meter"><i style={{ width: `${(100 * p.decided[k]) / p.losses}%` }} /></span><strong>{p.decided[k]}</strong></li>
        ))}
      </ul>
    </section>
  )
}
