import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'wouter'
import type { TimeClass } from '../core/types.ts'
import { ChessComError, findPlayer } from '../data/chesscom.ts'
import { db, type SavedPlayer } from '../data/db.ts'
import { TIME_CLASSES } from './format.ts'
import { loadSample } from './player.tsx'

const Board = lazy(() => import('./Board.tsx').then((m) => ({ default: m.Board })))

/** A real deciding move from the sample player's games. */
const EXAMPLE = {
  game: 'e9ea26aa-c1d4-11f1-b809-a9c32901000f',
  ply: 32,
  fen: 'r4rk1/p2n2pp/1p2pp1B/3p4/P2P2Q1/2q5/2P2PPP/1R3RK1 b - - 1 16',
  arrows: [{ from: 'f6', to: 'f5', color: 'var(--bad)' }, { from: 'f8', to: 'f7', color: 'var(--good)' }],
}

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
      <p className="wordmark">Rematch</p>
      <div className="home-main">
        <h1>Find out why you lose at chess</h1>
        <p className="lead">Rematch reads your last 50 rapid games, finds the move that decided each loss, and turns those moves into training.</p>
        <form onSubmit={submit} noValidate>
          <label htmlFor="username">Chess.com username</label>
          <div className="field">
            <input id="username" value={name} onChange={(e) => setName(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'username-error' : undefined} />
            <select aria-label="Time control" value={timeClass} onChange={(e) => setTimeClass(e.target.value as TimeClass)}>
              {TIME_CLASSES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </div>
          {error && <p id="username-error" className="problem" role="alert">{error}</p>}
          <div className="actions">
            <button className="primary" disabled={busy}>{busy ? 'Finding player…' : 'Analyse games'}</button>
            <Link href="/sample" className="button" onPointerEnter={() => void loadSample().catch(() => {})}>Try a sample player</Link>
          </div>
        </form>
        {recent.length > 0 && (
          <section className="recent">
            <h2>On this device</h2>
            <ul>{recent.map((p) => <li key={p.key}><Link href={`/p/${p.key}`}>{p.name}</Link></li>)}</ul>
          </section>
        )}
      </div>
      <figure className="home-example">
        <Suspense fallback={<div className="board-space" />}><Board fen={EXAMPLE.fen} side="b" arrows={EXAMPLE.arrows} /></Suspense>
        <figcaption>16… f5, played in 2.8 seconds, let White checkmate with Qxg7. Rf7 would have held. <Link href={`/sample/game/${EXAMPLE.game}/${EXAMPLE.ply}`}>See this game</Link></figcaption>
      </figure>
    </main>
  )
}
