import { lazy, Suspense, useEffect } from 'react'
import { Link, Route, Router, Switch, useLocation } from 'wouter'
import { useHashLocation } from 'wouter/use-hash-location'
import { Home } from './Home.tsx'
import { PlayerProvider, SampleProvider, usePlayer } from './player.tsx'
import { AnalysisStatus } from './AnalysisStatus.tsx'
import { Report } from './Report.tsx'
import { Games } from './Games.tsx'

// The board library is only needed once a game or puzzle is open.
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

function Shell() {
  const { name, sample, games, error } = usePlayer()
  const [path] = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [path])
  return (
    <>
      <header className="top">
        <Link href="~/" className="wordmark">Rematch</Link>
        <nav aria-label={`${name}'s pages`}>
          <Tab href="/" active={path === '/'}>Report</Tab>
          <Tab href="/games" active={path.startsWith('/game')}>Games</Tab>
          <Tab href="/train" active={path.startsWith('/train')}>Train</Tab>
        </nav>
      </header>
      <main>
        {sample
          ? <p className="status">Sample player: <strong>{name}</strong>. <Link href="~/">Analyse your own games</Link></p>
          : <AnalysisStatus />}
        {error ? null : games === null ? <p className="quiet">Loading games…</p> : (
          <Suspense fallback={<p className="quiet">Loading the board…</p>}>
            <Switch>
              <Route path="/" component={Report} />
              <Route path="/games" component={Games} />
              <Route path="/game/:id/:ply?">{(p) => <Review key={p.id} id={p.id} ply={p.ply ? Number(p.ply) : null} />}</Route>
              <Route path="/train/:set?">{(p) => <Train key={p.set ?? 'all'} set={p.set ?? null} />}</Route>
              <Route><Missing /></Route>
            </Switch>
          </Suspense>
        )}
      </main>
    </>
  )
}

function Tab({ href, active, children }: { href: string; active: boolean; children: string }) {
  return <Link href={href} aria-current={active ? 'page' : undefined}>{children}</Link>
}

function Missing() {
  return <div className="narrow"><h1>This page doesn't exist</h1><p><Link href="~/">Go to the start page</Link></p></div>
}

function Footer() {
  return (
    <footer>
      <p>Rematch isn't affiliated with or endorsed by Chess.com. It reads games from Chess.com's public data.</p>
      <p>Your games are analysed in this browser by <a href={`${import.meta.env.BASE_URL}engine/Copying.txt`}>Stockfish</a>, and results stay on this device. Free software under the GPL-3.0 license: <a href="https://github.com/wardelias/Rematch-Chess">source code</a>.</p>
    </footer>
  )
}
