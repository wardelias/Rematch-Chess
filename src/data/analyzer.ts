import type { RawGame, TimeClass } from '../core/types.ts'
import type { Evaluation } from '../core/uci.ts'
import { ANALYSIS_VERSION, analyzeGame } from '../core/analyze.ts'
import { ChessComError, gamesNewestFirst } from './chesscom.ts'
import { db, gameKey } from './db.ts'
import { engineCount, startEngine } from './engine-browser.ts'

/** The report is useful after this many games; the rest are filled in behind it. */
export const FIRST_BATCH = 50

export type Phase = 'idle' | 'loading' | 'waiting' | 'running' | 'paused' | 'done' | 'error'

export interface Progress {
  player: string | null
  timeClass: TimeClass
  phase: Phase
  error: string | null
  /** Games of this kind that are analysed so far, newest first. */
  done: number
  /** How many of the newest FIRST_BATCH games are among them. */
  firstDone: number
  /** Seconds of real time per game, over recent games. */
  pace: number | null
}

const IDLE: Progress = { player: null, timeClass: 'rapid', phase: 'idle', error: null, done: 0, firstDone: 0, pace: null }

/** Runs the engines for one player at a time and saves each game as soon as it is finished. */
class Analyzer {
  private progress: Progress = IDLE
  private listeners = new Set<() => void>()
  private run: AbortController | null = null

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  get = () => this.progress

  private set(change: Partial<Progress>) {
    this.progress = { ...this.progress, ...change }
    this.listeners.forEach((fn) => fn())
  }

  stop() {
    this.run?.abort()
    this.run = null
    this.progress = IDLE
    this.listeners.forEach((fn) => fn())
  }

  pause() {
    this.run?.abort()
    this.run = null
    this.set({ phase: 'paused' })
  }

  resume() {
    const { player, timeClass } = this.progress
    if (player) this.start(player, timeClass)
  }

  start(player: string, timeClass: TimeClass) {
    const p = this.progress
    if (this.run && p.player === player && p.timeClass === timeClass) return
    this.run?.abort()
    const run = new AbortController()
    this.run = run
    this.progress = { ...IDLE, player, timeClass, phase: 'loading' }
    this.set({})
    const work = () => this.work(player, timeClass, run.signal)
    // Two tabs analysing at once would do the same games twice.
    const guarded = navigator.locks
      ? navigator.locks.request('rematch-analysis', { ifAvailable: true }, async (lock) => {
          if (lock) return work()
          this.set({ phase: 'waiting' })
          return navigator.locks.request('rematch-analysis', { signal: run.signal }, work)
        })
      : work()
    guarded.catch((e: unknown) => {
      if (run.signal.aborted) return
      run.abort()
      this.run = null
      console.error(e)
      this.set({ phase: 'error', error: e instanceof ChessComError && e.message !== 'not-found' ? e.message : 'The analysis stopped unexpectedly. Your finished games are saved.' })
    })
  }

  private async work(player: string, timeClass: TimeClass, signal: AbortSignal) {
    const saved = await db.games.where('player').equals(player).toArray()
    const known = new Set(saved.filter((g) => g.summary.version === ANALYSIS_VERSION).map((g) => g.summary.id))
    const games = gamesNewestFirst(player, timeClass, signal)
    const cache = new Map<string, Evaluation>()
    const stamps: number[] = []
    let seen = 0
    let done = 0
    let firstDone = 0

    const finish = (index: number) => {
      done++
      if (index < FIRST_BATCH) firstDone++
      this.set({ phase: 'running', done, firstDone })
    }
    const nextNew = async (): Promise<{ raw: RawGame; index: number } | null> => {
      for (;;) {
        const step = await games.next()
        signal.throwIfAborted()
        if (step.done) return null
        const index = seen++
        if (!known.has(step.value.uuid)) return { raw: step.value, index }
        finish(index)
      }
    }

    const lane = async () => {
      let job = await nextNew()
      if (!job) return
      const engine = await startEngine()
      try {
        for (; job; job = await nextNew()) {
          await engine.newGame()
          const { summary, detail } = await analyzeGame(job.raw, player, engine, { cache, signal })
          signal.throwIfAborted()
          const key = gameKey(player, summary.id)
          await db.transaction('rw', db.games, db.details, async () => {
            await db.games.put({ key, player, summary })
            await db.details.put({ key, detail })
          })
          stamps.push(performance.now())
          if (stamps.length > 12) stamps.shift()
          if (stamps.length > 3) this.set({ pace: (stamps.at(-1)! - stamps[0]) / (stamps.length - 1) / 1000 })
          finish(job.index)
        }
      } finally {
        engine.close()
      }
    }

    await Promise.all(Array.from({ length: engineCount() }, lane))
    signal.throwIfAborted()
    this.run = null
    this.set({ phase: 'done' })
  }
}

export const analyzer = new Analyzer()
