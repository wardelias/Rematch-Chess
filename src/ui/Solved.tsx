import { useEffect, useMemo, useState } from 'react'
import { Link } from 'wouter'
import { habitPuzzles, habitSet, positionKey, type Puzzle } from '../core/training.ts'
import { loadSolved, type SolvedPosition } from '../data/schedule.ts'
import { ARROW, Board } from './Board.tsx'
import { plural, shortDate } from './format.ts'
import { usePlay } from './hooks.ts'
import { toArrow } from './moves.ts'
import { usePlayer } from './player.tsx'
import { Rook } from './Rook.tsx'
import { Tick } from './Tick.tsx'

const PAGE = 24

/** Everything the player has solved. It stays here for good. */
export function Solved() {
  const { id, games, coach } = usePlayer()
  const play = usePlay(id)
  const [list, setList] = useState<SolvedPosition[] | null>(null)
  const [shown, setShown] = useState(PAGE)
  useEffect(() => { loadSolved(id).then(setList, (e) => { console.error(e); setList([]) }) }, [id])
  // Positions from games that are loaded right now can be played again.
  const known = useMemo(() => {
    const out = new Map<string, Puzzle>()
    for (const game of games ?? []) for (const mistake of game.errors) out.set(positionKey(mistake.fen), { key: '', mistake, game, times: 1 })
    for (const p of habitPuzzles(coach?.habits ?? [])) out.set(p.key, p)
    return out
  }, [games, coach])
  if (!list) return <p className="quiet">Loading what you've solved…</p>
  if (!list.length) return <div className="message"><Rook mood="ok" /><h1>Nothing solved yet</h1><p>Every position you solve is kept here.</p><div className="acts"><Link href="/train" className="button primary">Play today's 5</Link></div></div>
  const sets = play?.fives?.length ?? 0
  return (
    <>
      <h1>{plural(list.length, 'position')} solved</h1>
      <p className="lead">{sets > 0 && `You've finished today's 5 on ${plural(sets, 'day')}. `}Solved positions don't come back by themselves. Tap one to play it again.</p>
      <ul className="cards">{list.slice(0, shown).map((s) => <li key={s.key}><SolvedCard solved={s} puzzle={known.get(s.key)} /></li>)}</ul>
      {list.length > shown && <button className="wide" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</button>}
    </>
  )
}

function SolvedCard({ solved: { key, at, about }, puzzle }: { solved: SolvedPosition; puzzle?: Puzzle }) {
  const m = puzzle?.mistake ?? about?.mistake
  const opening = puzzle?.habit?.opening ?? puzzle?.game?.opening ?? about?.opening
  const body = (
    <>
      <Board small fen={m?.fen ?? `${key} 0 1`} side={m?.side ?? (key.split(' ')[1] as 'w' | 'b')} arrows={m && [toArrow(m.bestUci, ARROW.better)]} />
      <div>
        <h2>{m ? `${m.bestSan}, not ${m.san}` : 'Solved position'}</h2>
        {opening && <p>{opening}{m && `, move ${Math.ceil(m.ply / 2)}`}</p>}
        <span className="badge" data-status="broken"><Tick /> Solved{at && ` ${shortDate(at / 1000)}`}</span>
      </div>
    </>
  )
  const set = puzzle && (puzzle.habit ? habitSet(puzzle.habit) : `${puzzle.game!.id}-${puzzle.mistake.ply}`)
  return set ? <Link href={`/train/${set}`} className="card">{body}</Link> : <div className="card">{body}</div>
}
