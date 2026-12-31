import { lazy, Suspense, useEffect } from 'react'
import { Link, Route, Router, Switch, useLocation } from 'wouter'
import { useHashLocation } from 'wouter/use-hash-location'
import { Bosses } from './Bosses.tsx'
import { Coach } from './Coach.tsx'
import { Games } from './Games.tsx'
import { Home } from './Home.tsx'
import { Openings } from './Openings.tsx'
import { Logo } from './Logo.tsx'
import { PlayerProvider, SampleProvider, usePlayer } from './player.tsx'
import { Solved } from './Solved.tsx'
import { Rook } from './Rook.tsx'

const Opening = lazy(() => import('./Opening.tsx'))
const Learn = lazy(() => import('./Learn.tsx'))
const Review = lazy(() => import('./Review.tsx'))
const Train = lazy(() => import('./Train.tsx'))

export function App() {
  return (
    <Router hook={useHashLocation}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/sample" nest><SampleProvider><Shell /></SampleProvider></Route>
        <Route path="/p/:player" nest>{({ player }) => <PlayerProvider key={player} id={player.toLowerCase()}><Shell /></PlayerProvider>}</Route>
        <Route><Missing /></Route>
      </Switch>
      <Footer />
    </Router>
  )
}

const TABS = [
  { href: '/', label: 'Coach', on: (p: string) => p === '/', icon: 'M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 5v-5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z' },
  { href: '/train', label: 'Play', on: (p: string) => p === '/solved' || p.startsWith('/train') && !/^\/train\/(boss|opening)/.test(p), icon: 'M6 3h3v3h2V3h2v3h2V3h3v7l-2 2v5l2 2v2H6v-2l2-2v-5l-2-2z' },
  { href: '/openings', label: 'Openings', on: (p: string) => p.startsWith('/opening') || p.startsWith('/learn') || p.startsWith('/train/opening'), icon: 'M2 4.5C5 3 8 3 11 5v15c-3-2-6-2-9-.5zM22 4.5C19 3 16 3 13 5v15c3-2 6-2 9-.5z' },
  { href: '/bosses', label: 'Bosses', on: (p: string) => p === '/bosses' || p.startsWith('/train/boss'), icon: 'M4 3l5 4h6l5-4v11a8 8 0 0 1-16 0zM8 11v3h3zm8 0v3h-3z' },
  { href: '/games', label: 'Games', on: (p: string) => p.startsWith('/game'), icon: 'M3 3h8v8H3zm10 10h8v8h-8zM13 3h8v8h-8zM3 13h8v8H3z' },
]

function Shell() {
  const { name, games, coach, error } = usePlayer()
  const [path] = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [path])
  if (error) return <Failed text={error} />
  // The board needs the room on these screens, so nothing sits above it.
  const board = /^\/(train|game|learn)\//.test(path) || path === '/train'
  return (
    <>
      <nav className="nav" aria-label={`${name}'s pages`}>
        <Link href="~/" className="wordmark"><Logo /></Link>
        {TABS.map((t) => (
          <Link key={t.href} href={t.href} aria-current={t.on(path) ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" fillRule="evenodd" aria-hidden="true"><path d={t.icon} /></svg>{t.label}
          </Link>
        ))}
      </nav>
      {!board && <header className="top"><Link href="~/" className="wordmark"><Logo /></Link></header>}
      <main>
        {games === null && !coach ? <p className="quiet">Loading games…</p> : (
          <Suspense fallback={<p className="quiet">Setting up the board…</p>}>
            <Switch>
              <Route path="/" component={Coach} />
              <Route path="/openings" component={Openings} />
              <Route path="/opening/:set">{(p) => <Opening key={p.set} set={p.set} />}</Route>
              <Route path="/learn/:set">{(p) => <Learn key={p.set} set={p.set} />}</Route>
              <Route path="/solved" component={Solved} />
              <Route path="/bosses" component={Bosses} />
              <Route path="/games" component={Games} />
              <Route path="/game/:id/:ply?">{(p) => <Review key={`${p.id}/${p.ply}`} id={p.id} ply={p.ply ? Number(p.ply) : null} />}</Route>
              <Route path="/train/:set?">{(p) => <Train key={p.set ?? 'today'} set={p.set ?? null} />}</Route>
              <Route><Missing /></Route>
            </Switch>
          </Suspense>
        )}
      </main>
    </>
  )
}

function Failed({ text }: { text: string }) {
  return (
    <main>
      <div className="message">
        <Rook mood="sad" />
        <h1>That didn't work</h1>
        <p role="alert">{text}</p>
        <div className="acts"><Link href="~/" className="button primary">Try another name</Link><button onClick={() => location.reload()}>Reload</button></div>
      </div>
    </main>
  )
}

function Missing() {
  return <main><div className="message"><Rook mood="sad" /><h1>This page doesn't exist</h1><div className="acts"><Link href="~/" className="button primary">Go to the start page</Link></div></div></main>
}

function Footer() {
  return (
    <footer>
      <p>Rematch isn't affiliated with or endorsed by Chess.com. It reads games from Chess.com's public data. Piece art by Colin M.L. Burnett.</p>
      <p>Your games are analysed in this browser by <a href={`${import.meta.env.BASE_URL}engine/Copying.txt`}>Stockfish</a>, and results stay on this device. To put your coaching into words, up to five repeated positions and their counts go to Claude, without your name. Free software under the GPL-3.0 license: <a href="https://github.com/wardelias/Rematch-Chess">source code</a>.</p>
    </footer>
  )
}
