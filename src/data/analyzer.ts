import type { RawGame, TimeClass } from '../core/types.ts'
import type { Evaluation, UciEngine } from '../core/uci.ts'
import { ANALYSIS_VERSION, analyzeGame } from '../core/analyze.ts'
import { confirmHabits, findRepeats, type Checker, type Checks, type CoachData, type Habit, type Repeat } from '../core/habits.ts'
import { EARLY_SIGN } from '../core/report.ts'
import { DAY, HISTORY_DAYS, toPast, type PastGame } from '../core/history.ts'
import { fixOpening } from '../core/openings.ts'
import { openingLines } from '../core/repertoire.ts'
import { Archive, ChessComError } from './chesscom.ts'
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
  coach: CoachData | null
  /** The habits to work on first are known on this visit, new games included. The rest of the check may still be running. */
  settled: boolean
}

type Show = (change: Partial<Progress>) => void

/** Habits are looked for in rapid and blitz together, whichever of the two is open. */
const habitClasses = (tc: TimeClass): TimeClass[] => (tc === 'rapid' || tc === 'blitz' ? ['rapid', 'blitz'] : [tc])
export const coachKey = (player: string, tc: TimeClass) => `${player}|${habitClasses(tc).join('+')}`

const IDLE: Progress = { player: null, timeClass: 'rapid', phase: 'idle', error: null, done: 0, firstDone: 0, pace: null, coach: null, settled: false }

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
    // Two tabs analysing at once would do the same games twice, so the tab opened last takes over.
    const guarded = navigator.locks ? navigator.locks.request('rematch-analysis', { steal: true }, work) : work()
    guarded.catch((e: unknown) => {
      if (run.signal.aborted) return
      run.abort()
      this.run = null
      if (e instanceof DOMException && e.name === 'AbortError') {
        // Another tab took over. Coming back to this one takes it back.
        this.set({ phase: 'waiting' })
        return
      }
      console.error(e)
      this.set({ phase: 'error', error: e instanceof ChessComError && e.message !== 'not-found' ? e.message : 'The analysis stopped unexpectedly. Your finished games are saved.' })
    })
  }

  /** Reads a year of games, fetching only the new ones. No engine needed, so opening scores are there within seconds. */
  private async history(player: string, timeClass: TimeClass, archive: Archive, set: Show, signal: AbortSignal): Promise<PastGame[]> {
    const key = coachKey(player, timeClass)
    const [saved, kept] = await Promise.all([db.coach.get(key), db.past.get(key)])
    // Rows saved by an interrupted check can lack the history. Their habits are still good, and get a new history below.
    if (saved?.data.history && saved.data.scanned) set({ coach: saved.data })
    const classes = habitClasses(timeClass)
    const start = Date.now() / 1000 - HISTORY_DAYS * DAY
    // Games saved before opening names were fixed.
    const old = (kept?.games ?? []).filter((g) => g.endTime > start).map((g) => ({ ...g, opening: fixOpening(g.opening) }))
    const fresh = await archive.since(Math.max(start, ...old.map((g) => g.endTime)), classes)
    const games = [...old, ...fresh.map((g) => toPast(g, player))]
    signal.throwIfAborted()
    await db.past.put({ key, games })
    set({
      coach: {
        history: games.map(({ line: _, url: __, ...g }) => g),
        scanned: { games: games.length, classes },
        lines: openingLines(games),
        habits: saved?.data.habits ?? [],
        checking: { done: 0, total: 0 },
      },
    })
    return games
  }

  /** Looks for repeated moves, and at how the known ones went in games played since. */
  private async habits(player: string, timeClass: TimeClass, games: PastGame[], engines: Checker[], set: Show, signal: AbortSignal) {
    const key = coachKey(player, timeClass)
    const [saved, followed] = await Promise.all([db.coach.get(key), db.follow.where('player').equals(player).toArray()])
    const keep = new Set(followed.map((f) => f.key.slice(player.length + 1)))
    const known = saved?.data.habits ?? []
    const save = async (habits: Habit[], checking: CoachData['checking'], checks: Checks) => {
      // The position being checked still finishes after an interruption. By then the rest of the record belongs to another run, or is gone.
      if (signal.aborted || !this.progress.coach) return
      const coach: CoachData = { ...this.progress.coach, habits, checking }
      set({ coach })
      await db.coach.put({ key, data: coach, checks })
    }
    let last = performance.now()
    let shown = known.length
    const keepKnown = (found: Habit[]) => {
      const now = new Set(found.map((h) => h.id))
      return [...found, ...known.filter((h) => !now.has(h.id))]
    }
    const confirm = (repeats: Repeat[], old: Checks, total: number, full: boolean) => confirmHabits(repeats, engines, {
      checks: old, signal,
      onSettled: (done, found, checks) => {
        if (!full) return
        void save(keepKnown(found), { done, total }, { ...old, ...checks })
        set({ settled: true })
      },
      onProgress: (done, found, checks) => {
        // A new find shows at once. Otherwise this only keeps the count moving.
        if (performance.now() - last < 1500 && found.length <= shown) return
        last = performance.now()
        shown = Math.max(shown, found.length)
        void save(keepKnown(found), { done, total }, { ...old, ...checks })
      },
    })
    let old: Checks = saved?.checks ?? {}
    let all: Repeat[]
    if (saved) all = await findRepeats(games, { keep, signal })
    else {
      // The first visit starts with the moves played most, which is where the headline comes from. The full search runs meanwhile.
      const common = (await findRepeats(games, { common: true, signal })).filter((r) => r.seen.filter((v) => v.uci === r.uci).length >= EARLY_SIGN)
      const [repeats, first] = await Promise.all([findRepeats(games, { keep, signal }), confirm(common, old, common.length, false)])
      all = repeats
      old = first.checks
    }
    const { habits, checks } = await confirm(all, old, all.length, true)
    signal.throwIfAborted()
    await save(habits, null, checks)
    signal.throwIfAborted()
    set({ settled: true })
  }

  private async work(player: string, timeClass: TimeClass, signal: AbortSignal) {
    // An interrupted run has nothing to show any more: the screen may already be on another player or time control.
    const set: Show = (change) => { if (!signal.aborted) this.set(change) }
    const runKey = `${player}|${timeClass}|${ANALYSIS_VERSION}`
    const [rows, run] = await Promise.all([db.games.where('player').equals(player).toArray(), db.runs.get(runKey)])
    const mine = rows.map((r) => r.summary).filter((g) => g.version === ANALYSIS_VERSION && g.timeClass === timeClass)
    const known = new Set(mine.map((g) => g.id))
    // After one full pass, everything up to that point is done and only newer games are fetched.
    const from = run?.upTo ?? 0
    const settled = mine.filter((g) => g.endTime <= from).length
    const archive = new Archive(player, signal)
    const games = archive.newestFirst(timeClass, from)
    const past = this.history(player, timeClass, archive, set, signal)
    past.catch(() => {})
    const cache = new Map<string, Evaluation>()
    const stamps: number[] = []
    let seen = 0
    let done = settled
    let firstDone = Math.min(FIRST_BATCH, settled)
    let newest = from
    if (done) set({ phase: 'running', done, firstDone })

    const finish = (index: number) => {
      done++
      if (index < FIRST_BATCH) firstDone = Math.min(FIRST_BATCH, firstDone + 1)
      set({ phase: 'running', done, firstDone })
    }
    const nextNew = async (): Promise<{ raw: RawGame; index: number } | null> => {
      for (;;) {
        const step = await games.next()
        signal.throwIfAborted()
        if (step.done) return null
        const index = seen++
        newest = Math.max(newest, step.value.end_time)
        if (!known.has(step.value.uuid)) return { raw: step.value, index }
        finish(index)
      }
    }

    const lanes = engineCount()
    const running: (Promise<UciEngine> | undefined)[] = []
    const engineOf = (lane: number) => (running[lane] ??= startEngine())
    const checker = (lane: number): Checker => ({
      evaluate: async (fen, limit) => (await engineOf(lane)).evaluate(fen, limit),
      newGame: async () => (await engineOf(lane)).newGame(),
    })
    let habitsTaken = false
    let left = false
    let release = () => {}
    // A second engine helps until the headline is there. Then it moves on to the games.
    const helped = new Promise<void>((r) => (release = r))
    const habits = async () => {
      habitsTaken = true
      const helper: Checker = {
        ...checker(1),
        leave: (checked, found) => {
          left ||= checked >= 40 || found.some((h) => h.times >= EARLY_SIGN)
          if (left) release()
          return left
        },
      }
      try {
        await this.habits(player, timeClass, await past, lanes > 1 ? [checker(0), helper] : [checker(0)], set, signal)
      } finally {
        release()
      }
    }
    const lane = async (index: number) => {
      const getEngine = () => engineOf(index)
      try {
        for (;;) {
          // Repeated moves need little engine time and make the headline, so they go first. A lone engine does the first games first.
          if (index === 1) await helped
          if (index === 0 && !habitsTaken && (lanes > 1 || seen >= FIRST_BATCH)) await habits()
          const job = await nextNew()
          if (!job) break
          const engine = await getEngine()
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
          if (stamps.length > 3) set({ pace: (stamps.at(-1)! - stamps[0]) / (stamps.length - 1) / 1000 })
          finish(job.index)
        }
        if (index === 0 && !habitsTaken) await habits()
      } finally {
        void running[index]?.then((e) => e.close(), () => {})
      }
    }

    await Promise.all(Array.from({ length: lanes }, (_, i) => lane(i)))
    signal.throwIfAborted()
    await db.runs.put({ key: runKey, upTo: newest })
    signal.throwIfAborted()
    this.run = null
    set({ phase: 'done' })
  }
}

export const analyzer = new Analyzer()

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && analyzer.get().phase === 'waiting') analyzer.resume()
})
