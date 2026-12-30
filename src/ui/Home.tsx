import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'wouter'
import type { TimeClass } from '../core/types.ts'
import { ChessComError, findPlayer } from '../data/chesscom.ts'
import { db, type SavedPlayer } from '../data/db.ts'
import { ARROW, Board, type BoardArrow } from './Board.tsx'
import { TIME_CLASSES } from './format.ts'
import { Logo } from './Logo.tsx'
import { playOn, still, toArrow } from './moves.ts'
import { loadSample } from './player.tsx'

export function Home() {
  const [, go] = useLocation()
  const [name, setName] = useState('')
  const [timeClass, setTimeClass] = useState<TimeClass>('rapid')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recent, setRecent] = useState<SavedPlayer[]>([])
  useEffect(() => { db.players.orderBy('openedAt').reverse().limit(5).toArray().then(setRecent, () => {}) }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Enter a chess.com username first.')
    setBusy(true)
    setError(null)
    try {
      const found = await findPlayer(name)
      const key = found.toLowerCase()
      await db.players.put({ key, name: found, timeClass, openedAt: Date.now() })
      go(`/p/${key}`)
    } catch (err) {
      setError(err instanceof ChessComError ? err.message : 'Something went wrong while opening that player. Try again.')
      setBusy(false)
    }
  }

  return (
    <main className="home">
      <div className="home-head">
        <p className="wordmark"><Logo /></p>
        <h1>Replay your blunders. Win this time.</h1>
      </div>
      <Example />
      <div className="home-main">
        <p className="lead">Rematch finds the mistakes you keep making in your own games, and trains you out of them.</p>
        <form onSubmit={submit} noValidate>
          <label htmlFor="username">Your chess.com username</label>
          <div className="field">
            <input id="username" value={name} onChange={(e) => setName(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'username-error' : undefined} />
            <select aria-label="Time control" value={timeClass} onChange={(e) => setTimeClass(e.target.value as TimeClass)}>
              {TIME_CLASSES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </div>
          {error && <p id="username-error" className="problem" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Finding player…' : 'Find my mistakes'}</button>
        </form>
        <Link href="/sample" className="button" onPointerEnter={() => void loadSample().catch(() => {})}>Try a sample player</Link>
        {recent.length > 0 && <p className="recent">On this device: {recent.map((p) => <Link key={p.key} href={`/p/${p.key}`}>{p.name}</Link>)}</p>}
      </div>
    </main>
  )
}

/** A real deciding move from the sample player's games. */
const EXAMPLE = { game: 'e9ea26aa-c1d4-11f1-b809-a9c32901000f', ply: 32, fen: 'r4rk1/p2n2pp/1p2pp1B/3p4/P2P2Q1/2q5/2P2PPP/1R3RK1 b - - 1 16', played: 'f6f5', reply: 'Qxg7#', better: 'f8f7' }
const blunder = playOn(EXAMPLE.fen, EXAMPLE.played)!
const mate = playOn(blunder.fen, EXAMPLE.reply)!
const saved = playOn(EXAMPLE.fen, EXAMPLE.better)!
const FRAMES: { fen: string; last: string | null; tone?: 'good' | 'bad'; arrows: BoardArrow[]; text: string; ms: number }[] = [
  { fen: EXAMPLE.fen, last: null, arrows: [], text: 'A real game. Black to move.', ms: 1800 },
  { fen: blunder.fen, last: blunder.uci, tone: 'bad', arrows: [], text: 'Black pushes a pawn, in 2.8 seconds.', ms: 1800 },
  { fen: mate.fen, last: mate.uci, tone: 'bad', arrows: [toArrow(mate.uci, ARROW.played)], text: 'Queen takes g7. Checkmate.', ms: 2600 },
  { fen: EXAMPLE.fen, last: null, arrows: [toArrow(saved.uci, ARROW.better)], text: 'Rewind. The rook could have saved it.', ms: 1800 },
  { fen: saved.fen, last: saved.uci, tone: 'good', arrows: [toArrow(saved.uci, ARROW.better)], text: 'Rook to f7 guards the king.', ms: 0 },
]

function Example() {
  const [at, setAt] = useState(() => (still() ? FRAMES.length - 1 : 0))
  const frame = FRAMES[at]
  const done = at === FRAMES.length - 1
  useEffect(() => {
    if (done) return
    const t = setTimeout(() => setAt(at + 1), frame.ms)
    return () => clearTimeout(t)
  }, [at, done, frame])
  return (
    <figure className="home-example">
      <Board fen={frame.fen} side="b" last={frame.last} tone={frame.tone} arrows={frame.arrows} />
      <figcaption>
        {frame.text} {done && <><button className="text" onClick={() => setAt(0)}>Watch again</button> or <Link href={`/sample/train/${EXAMPLE.game}-${EXAMPLE.ply}`}>play it yourself</Link></>}
      </figcaption>
    </figure>
  )
}
