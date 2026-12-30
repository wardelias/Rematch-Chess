import { useCallback, useEffect, useRef, useState } from 'react'
import type { Roster } from '../core/bosses.ts'
import type { Progress } from '../core/review.ts'
import type { UciEngine } from '../core/uci.ts'
import { liveQuery } from 'dexie'
import { db, type SavedPlay } from '../data/db.ts'
import { startEngine } from '../data/engine-browser.ts'
import { loadFollowed, loadProgress } from '../data/schedule.ts'
import { ARROW, type BoardArrow } from './Board.tsx'
import { playOn, toArrow, type Played } from './moves.ts'
import { play } from './sound.ts'

/** One engine per screen, started on first use and closed when the screen goes. */
export function useEngine() {
  const engine = useRef<Promise<UciEngine> | null>(null)
  useEffect(() => () => {
    void engine.current?.then((e) => e.close(), () => {})
    engine.current = null
  }, [])
  return useCallback(() => (engine.current ??= startEngine()), [])
}

export interface Training {
  progress: Map<string, Progress>
  /** Habits being worked on, and since when. */
  followed: Map<string, number>
  roster: Roster
  play: SavedPlay
}

export const NO_TRAINING: Training = { progress: new Map(), followed: new Map(), roster: [], play: { player: '' } }

export async function loadTraining(id: string): Promise<Training> {
  const [progress, followed, saved] = await Promise.all([loadProgress(id), loadFollowed(id), db.play.get(id)])
  return { progress, followed, roster: saved?.roster ?? [], play: saved ?? { player: id } }
}

/** XP, stars and training days, kept up to date as they change. Null while they load. */
export function usePlay(id: string): SavedPlay | null {
  const [play, setPlay] = useState<SavedPlay | null>(null)
  useEffect(() => {
    const sub = liveQuery(() => db.play.get(id)).subscribe({ next: (p) => setPlay(p ?? { player: id }), error: console.error })
    return () => sub.unsubscribe()
  }, [id])
  return play
}

/** What this device knows about the player's training. Null while it loads. */
export function useTraining(id: string): Training | null {
  const [state, setState] = useState<Training | null>(null)
  useEffect(() => {
    let live = true
    loadTraining(id).catch((e) => { console.error(e); return NO_TRAINING }).then((t) => live && setState(t))
    return () => { live = false }
  }, [id])
  return state
}

export interface LineView { fen: string; last: string | null; arrows: BoardArrow[]; step: Played | null; index: number; total: number; done: boolean }

/** Plays a line out on the board, one move at a time. */
export function useLine() {
  const [line, setLine] = useState<{ fen: string; steps: Played[]; index: number; tone: 'better' | 'played' } | null>(null)
  useEffect(() => {
    if (!line || line.index >= line.steps.length) return
    const t = setTimeout(() => {
      play('move')
      setLine({ ...line, index: line.index + 1 })
    }, line.index ? 1100 : 500)
    return () => clearTimeout(t)
  }, [line])
  const start = useCallback((fen: string, moves: string[], tone: 'better' | 'played') => {
    const steps: Played[] = []
    for (const m of moves) {
      const next = playOn(steps.at(-1)?.fen ?? fen, m)
      if (!next) break
      steps.push(next)
    }
    setLine({ fen, steps, index: 0, tone })
  }, [])
  const stop = useCallback(() => setLine(null), [])
  const step = line && line.index ? line.steps[line.index - 1] : null
  const view: LineView | null = line && {
    fen: step?.fen ?? line.fen, last: step?.uci ?? null, arrows: step ? [toArrow(step.uci, ARROW[line.tone])] : [],
    step, index: line.index, total: line.steps.length, done: line.index >= line.steps.length,
  }
  return { view, tone: line?.tone ?? null, start, stop }
}
