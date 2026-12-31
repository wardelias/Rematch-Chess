import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Link } from 'wouter'
import { levelOf, XP } from '../core/levels.ts'
import { buildLine, type LineMove } from '../core/lines.ts'
import { learnable, masteryKey } from '../core/mastery.ts'
import { findOpening, gamesIn, openingSet, type OpeningStats } from '../core/repertoire.ts'
import { EARLY_SIGN } from '../core/report.ts'
import { capital, moveWords } from '../core/words.ts'
import { startEngine } from '../data/engine-browser.ts'
import { loadMastery, saveClean, saveLine } from '../data/mastery.ts'
import { award } from '../data/schedule.ts'
import { ARROW, Board } from './Board.tsx'
import { COLOR, numbered, plural } from './format.ts'
import { usePlay } from './hooks.ts'
import { Xp } from './Level.tsx'
import { useMastery } from './mastery.ts'
import { playOn, still, toArrow } from './moves.ts'
import { usePlayer } from './player.tsx'
import { Rook, type Mood } from './Rook.tsx'
import { play } from './sound.ts'
import { MiniStars } from './Openings.tsx'
import { Mute } from './Train.tsx'

/** Practises the first moves of an opening until they're known by heart. */
export default function Learn({ set }: { set: string }) {
  const player = usePlayer()
  const { id, coach } = player
  // The opening stays the same while new games come in.
  const found = useRef<OpeningStats | null>(null)
  if (!found.current && coach) found.current = findOpening(coach.history, set)
  const row = found.current
  const [ready, setReady] = useState<{ line: LineMove[]; known: boolean } | null>(null)
  const [done, setDone] = useState(0)
  const [failed, setFailed] = useState(false)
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
        let line = saved?.line ?? (await latest.current.lines())[key]
        if (!line) {
          const games = gamesIn(row, await latest.current.past())
          const engine = await startEngine()
          close = () => engine.close()
          abort.signal.throwIfAborted()
          line = await buildLine(games, row.side, engine, { habits: latest.current.coach?.habits, signal: abort.signal, onMove: (n) => !abort.signal.aborted && setDone(n) })
        }
        if (abort.signal.aborted) return
        const kept = await saveLine(id, key, line)
        if (!abort.signal.aborted) setReady({ line: kept.line!, known: Boolean(kept.learned) })
      } catch (e) {
        if (abort.signal.aborted) return
        console.error(e)
        setFailed(true)
      } finally { close?.() }
    })()
    return () => { abort.abort(); close?.() }
  }, [enough, failed, id, row])

  const back = `/opening/${set}`
  if (!coach) return <p className="quiet">Loading your openings…</p>
  if (!row || !enough) {
    return <div className="message"><Rook mood="ok" /><h1>No line for this one yet</h1><p>{row ? `A line needs ${EARLY_SIGN} games with the opening. You have ${row.games}.` : 'You haven\'t played this opening in the last 12 months.'}</p><div className="acts"><Link href={row ? back : '/openings'} className="button primary">Back to {row ? row.name : 'your openings'}</Link></div></div>
  }
  if (failed) return <div className="message"><Rook mood="sad" /><h1>Your line couldn't be made</h1><p role="alert">The chess engine stopped. Nothing you've saved is lost.</p><div className="acts"><button className="primary" onClick={() => setFailed(false)}>Try again</button><Link href={back} className="button">Back</Link></div></div>
  if (!ready) {
    return (
      <div className="message"><Rook mood="ok" /><h1>Making your line…</h1>
        <p>The engine checks your usual moves in {plural(row.games, 'game')}, and swaps the ones that cost you. This happens once and takes a few seconds.</p>
        <div className="meter" role="progressbar" aria-label="Moves checked" aria-valuemin={0} aria-valuemax={8} aria-valuenow={Math.min(8, done)}><i style={{ width: `${Math.min(100, (100 * done) / 8)}%` }} /></div>
      </div>
    )
  }
  return <Practice key={set} row={row} set={set} line={ready.line} known={ready.known} />
}

type Mode = 'show' | 'memory'

function Practice({ row, set, line, known }: { row: OpeningStats; set: string; line: LineMove[]; known: boolean }) {
  const { id } = usePlayer()
  const { side } = row
  const boards = useMemo(() => {
    const c = new Chess()
    return [c.fen(), ...line.map((m) => { c.move(m.san); return c.fen() })]
  }, [line])
  const mine = useCallback((i: number) => (i % 2 === 0) === (side === 'w'), [side])
  const yours = useMemo(() => line.map((_, i) => i).filter(mine), [line, mine])
  const [mode, setMode] = useState<Mode>(known ? 'memory' : 'show')
  /** Moves played so far. */
  const [at, setAt] = useState(0)
  const [missed, setMissed] = useState<number[]>([])
  /** The last try that wasn't the line's move. */
  const [other, setOther] = useState<{ at: number; san: string | null } | null>(null)
  const [result, setResult] = useState<{ was: 'learned' | 'remembered' | 'again'; xp: number } | null>(null)
  const over = at >= line.length
  const turn = !over && mine(at)
  const wrong = other?.at === at ? other : null

  useEffect(() => {
    if (over || turn) return
    const t = setTimeout(() => { play('move'); setAt(at + 1) }, still() ? 200 : 650)
    return () => clearTimeout(t)
  }, [at, over, turn])

  const begin = (next: Mode) => { setMode(next); setAt(0); setMissed([]); setOther(null); setResult(null) }
  const miss = (san: string | null) => {
    if (mode === 'memory') setMissed((m) => (m.includes(at) ? m : [...m, at]))
    setOther({ at, san })
    play(san ? 'wrong' : 'hint')
  }
  const onMove = (uci: string) => {
    if (uci !== line[at].uci) return miss(playOn(boards[at], uci)!.move.san)
    const last = at === yours.at(-1)
    play(last ? 'done' : 'move')
    setAt(at + 1)
    setOther(null)
    if (!last || mode === 'show') return
    if (missed.length) { award(id, {}).catch(console.error); return }
    saveClean(id, masteryKey(row)).then(async (was) => {
      const xp = was === 'learned' ? XP.line : was === 'remembered' ? XP.remembered : 0
      await award(id, { xp })
      setResult({ was, xp })
    }, console.error)
  }

  if (over && mode === 'memory' && !missed.length) {
    return result ? <Known row={row} set={set} line={line} {...result} again={() => begin('memory')} /> : <p className="quiet">Saving…</p>
  }
  const move = line[at]
  const next = turn ? playOn(boards[at], move.san)!.move : null
  const lastMove = at ? line[at - 1] : null
  const n = yours.indexOf(at)
  const guide = turn && (mode === 'show' || wrong)
  const [mood, title, text] = ((): [Mood, string, string] => {
    if (over) return mode === 'show' ? ['win', 'That\'s the line.', 'Now play it from memory. No arrows this time.']
      : ['ok', `${yours.length - missed.length} of ${yours.length} from memory.`, 'Go again. It counts once you get through without a miss.']
    if (!turn) return ['ok', at ? 'Good.' : mode === 'show' ? 'Let\'s learn your line.' : 'From memory.', `${COLOR[side === 'w' ? 'b' : 'w']} is about to move.`]
    if (wrong) return ['sad', wrong.san ? `${wrong.san} isn't in this line.` : `It's ${moveWords(next!)}.`, wrong.san ? `Play ${moveWords(next!)}. Follow the arrow.` : 'Follow the arrow.']
    if (mode === 'show') return ['ok', `${capital(moveWords(next!))}.`, why(move)]
    return ['ok', 'Your move.', lastMove ? `They played ${moveWords(playOn(boards[at - 1], lastMove.san)!.move)}.` : `You're ${COLOR[side]}.`]
  })()
  return (
    <div className="train">
      <header className="train-head">
        <h1>{row.name}</h1>
        <div className="dots" role="img" aria-label={over ? 'End of the line' : `Move ${Math.max(1, yours.filter((i) => i <= at).length)} of ${yours.length}`}>
          {yours.map((i) => <i key={i} data-state={missed.includes(i) ? 'missed' : i < at ? 'solved' : i === at ? 'now' : undefined} />)}
        </div>
        <Mute />
      </header>
      <div className="play">
        <div className="play-board">
          <Board fen={boards[at]} side={side} last={lastMove?.uci} arrows={guide ? [toArrow(move.uci, ARROW.better)] : []} shake={Boolean(wrong?.san)} onMove={turn ? onMove : undefined} />
        </div>
        <div className="panel">
          <p className="context">{over ? numbered(line.map((m) => m.san)) : `${mode === 'show' ? 'With arrows' : 'From memory'}${n >= 0 ? `, move ${n + 1} of ${yours.length}` : ''}. ${lastMove && turn ? source(lastMove) : ''}`}</p>
          <div className="say"><Rook key={mood} mood={mood} /><div className="bubble" aria-live="polite"><h2>{title}</h2><p>{text}</p></div></div>
          <div className="acts">
            {over ? <button autoFocus className="primary go" onClick={() => begin('memory')}>{mode === 'show' ? 'Play it from memory' : 'Go again'}</button>
              : mode === 'memory' && turn && !wrong ? <button className="primary" onClick={() => miss(null)}>Show me</button> : null}
            {(over || mode === 'memory') && <button onClick={() => begin('show')}>With arrows</button>}
            {mode === 'show' && !over && <button onClick={() => begin('memory')}>I know this, test me</button>}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Why this move is in the line. */
function why(m: LineMove): string {
  if (m.instead) return `You usually play ${m.instead.san} here, which costs you ${plural(m.instead.cost, 'point')} of win chance.`
  if (m.from === 'engine') return m.of ? `The engine's choice. Your games rarely get this far.` : 'The engine\'s choice. None of your games got this far.'
  return m.games === m.of ? `You always play this: ${plural(m.of, 'game')}.` : `Your usual move, in ${m.games} of ${plural(m.of, 'game')}.`
}

/** Where the other side's move comes from. */
const source = (m: LineMove) => (m.from === 'engine' ? 'Their move is the engine\'s best.' : `They played ${m.san} in ${m.games} of ${plural(m.of, 'game')}.`)

function Known({ row, set, line, was, xp, again }: { row: OpeningStats; set: string; line: LineMove[]; was: 'learned' | 'remembered' | 'again'; xp: number; again(): void }) {
  const { id, coach } = usePlayer()
  const saved = usePlay(id)
  const rows = useMemo(() => [row, ...learnable(coach!.history, row)], [row, coach])
  const mastery = useMastery(rows)
  const own = mastery?.get(masteryKey(row))
  // A variation this line already runs through has little new to learn.
  const inside = line.map((m) => m.san).join(' ')
  const next = mastery && rows.slice(1).find((r) => r.name !== row.name && !mastery.get(masteryKey(r))?.stars[0] && !((usual) => usual && usual.split(' ').length > 4 && inside.startsWith(usual))(coach!.lines?.[masteryKey(r)]))
  const levelUp = xp > 0 && saved?.xp !== undefined && levelOf(saved.xp).level > levelOf(saved.xp - xp).level
  useEffect(() => { if (levelUp) play('level') }, [levelUp])
  const text = was === 'learned' ? 'You played it from memory without a miss. Play it again on another day to show it stuck.'
    : was === 'remembered' ? 'You still know it on another day. That\'s how it sticks.' : 'Still no misses. Try it in a real game.'
  return (
    <div className="summary">
      <div className="summary-top"><Rook mood="win" /><div><h1>{was === 'learned' ? 'Line learned!' : was === 'remembered' ? 'It stuck!' : 'You know this one'}</h1><p>{text}</p></div></div>
      <div className="earned">
        {own && <p><MiniStars stars={own.stars} /> <span>{row.name}, level {own.level}</span></p>}
        {xp > 0 && <p><strong>+{xp} XP</strong>{levelUp && <span className="badge" data-status="improving">Level up!</span>}</p>}
        {saved && <Xp xp={saved.xp ?? 0} />}
      </div>
      <p className="basis">{numbered(line.map((m) => m.san))}</p>
      <div className="acts">
        {next && <Link href={`/learn/${openingSet(next)}`} className="button primary">Next: {next.name.split(': ')[1]}</Link>}
        <Link href={`/opening/${set}`} className={`button ${next ? '' : 'primary'}`}>Back to the opening</Link>
        <button onClick={again}>Play it again</button>
      </div>
    </div>
  )
}
