import { Chess } from 'chess.js'
import type { Evaluator } from './analyze.ts'
import type { Mistake, TimeClass } from './types.ts'
import type { Evaluation, Limit } from './uci.ts'
import type { Past, PastGame } from './history.ts'
import { accept } from './accept.ts'
import { OPENING_MOVES } from './analyze.ts'
import { winChance } from './score.ts'
import { explainMistake, freePiece, playUci, toSan } from './tactics.ts'
import { positionKey } from './training.ts'

/** The same position, the same move, at least this often. */
export const REPEATS = 3
/** Win-chance points a repeated move must cost before it counts, at both deep looks. */
export const HABIT_COST = 5
/** A glance that only decides what to check first. */
export const GLANCE: Limit = { depth: 8, nodes: 60_000 }
export const QUICK: Limit = { depth: 12, nodes: 400_000 }
/** For moves that look harmless at first. Without it, a few real habits slip through. */
export const SECOND: Limit = { depth: 15 }
export const DEEP: Limit = { depth: 18 }
/** Moves that sit right on the bar flicker between depths, so the cost has to hold here too. */
export const DEEPER: Limit = { depth: 20 }
/** The quick look can miss most of a cost, so the bar for a deep one is low. At 3, real habits worth 8 points slipped through. */
const WORTH_CHECKING = 1.5
/** What happened in the last few real games that reached a position decides where a habit stands. */
export const RECENT = 3

/** One real game that reached the position. */
export interface Visit {
  id: string
  url: string
  endTime: number
  timeClass: TimeClass
  san: string
  uci: string
  /** The move was within three points of the best one. */
  good: boolean
}

/** A move the player chose again and again in one position. */
export interface Repeat {
  id: string
  fen: string
  san: string
  uci: string
  opening: string
  /** The opponent's move that led there. */
  lead: { fen: string; uci: string } | null
  /** Every game that reached the position, oldest first. */
  seen: Visit[]
}

/** A repeat that the engine confirmed costs something. */
export interface Habit {
  /** Position and move. */
  id: string
  /** Position key, shared with training progress. */
  key: string
  /** Times the move was played, and times the position was reached. */
  times: number
  visits: number
  opening: string
  lead: { fen: string; uci: string } | null
  seen: Visit[]
  mistake: Mistake
  /** The piece the better move takes for nothing. */
  free: string | null
}

/** What the Coach screen needs besides the analysed games. */
export interface CoachData {
  /** A year of finished games. */
  history: Past[]
  scanned: { games: number; classes: TimeClass[] }
  /** The usual first moves of each opening, see `openingLines`. Missing in data saved before the Openings tab. */
  lines?: Record<string, string>
  /** Most win chance lost in total first. */
  habits: Habit[]
  /** Null once every repeated move has been checked. */
  checking: { done: number; total: number } | null
}

/** The habits to work on first: one training set. */
export const topHabits = (habits: Habit[]) => habits.filter(isCurrent).slice(0, 5)

/**
 * The habits to show and train: the top five, and the next five once every one of those is solved.
 * Solved ones stay in the list.
 */
export function openHabits(habits: Habit[], solved: (h: Habit) => boolean): Habit[] {
  const current = habits.filter(isCurrent)
  let n = 5
  while (n < current.length && current.slice(0, n).every(solved)) n += 5
  return current.slice(0, n)
}

/** A habit with its story in real games since work on it began. */
export interface Tracked {
  habit: Habit
  /** Null while it hasn't been trained and still shows up. */
  status: HabitStatus | null
  since: number
  /** Trained here, rather than dropped before Rematch ever saw it. */
  trained: boolean
}

/** `followed` says when work on each habit began. */
export function track(habit: Habit, followed: Map<string, number>): Tracked {
  const started = followed.get(habit.id)
  const since = started ?? lastPlayed(habit)
  return { habit, since, trained: started !== undefined, status: started === undefined && isCurrent(habit) ? null : habitStatus(habit, since) }
}

/**
 * Splits the habits into the ones still showing up and the ones on their way out.
 * Trained habits always stay in one of the two, so nothing being worked on disappears.
 */
export function trackHabits(habits: Habit[], followed: Map<string, number>, solved: (h: Habit) => boolean = () => false): { now: Tracked[]; leaving: Tracked[] } {
  const all = habits.map((h) => track(h, followed))
  const top = new Set(openHabits(habits, solved))
  const rank = (t: Tracked) => (t.trained ? 0 : 2) + (t.status === 'broken' ? 0 : 1)
  return {
    now: all.filter((t) => t.status !== 'broken' && (top.has(t.habit) || (t.trained && isCurrent(t.habit)))),
    leaving: all.filter((t) => t.status === 'broken' || (!isCurrent(t.habit) && (t.trained || t.status === 'improving'))).sort((a, b) => rank(a) - rank(b)),
  }
}

export type HabitStatus = 'unseen' | 'still' | 'improving' | 'broken'

const byTime = (a: { endTime: number }, b: { endTime: number }) => a.endTime - b.endTime
const share = (visits: Visit[]) => (visits.length ? visits.filter((v) => v.good).length / visits.length : 0)

/** Where a habit stands in the real games played after `since`. */
export function habitStatus(habit: Pick<Habit, 'seen'>, since: number): HabitStatus {
  const seen = [...habit.seen].sort(byTime)
  const after = seen.filter((v) => v.endTime > since)
  if (!after.length) return 'unseen'
  const last = after.slice(-RECENT)
  if (last.length === RECENT && last.every((v) => v.good)) return 'broken'
  return share(after) > share(seen.filter((v) => v.endTime <= since)) ? 'improving' : 'still'
}

/** Times the habit move was played and the position was reached, before and after a moment. */
export function beforeAfter(habit: Pick<Habit, 'seen' | 'mistake'>, since: number) {
  const count = (visits: Visit[]) => ({ times: visits.filter((v) => v.uci === habit.mistake.uci).length, visits: visits.length })
  return { before: count(habit.seen.filter((v) => v.endTime <= since)), after: count(habit.seen.filter((v) => v.endTime > since)) }
}

/** Still showing up: played in one of the last few games that got there. */
export const isCurrent = (h: Habit) => h.times >= REPEATS && [...h.seen].sort(byTime).slice(-RECENT).some((v) => v.uci === h.mistake.uci)

/** The last time the habit was played: a habit that was dropped before Rematch ever saw it counts from there. */
export const lastPlayed = (h: Habit) => Math.max(0, ...h.seen.filter((v) => v.uci === h.mistake.uci).map((v) => v.endTime))

interface Node { fen: string; key: string; next: Map<string, { node: Node; uci: string }> }

interface Line { games: number; next: Map<string, Line> }

/** How many games follow each line, move by move. */
function countLines(games: PastGame[]): Line {
  const root: Line = { games: games.length, next: new Map() }
  for (const g of games) {
    let at = root
    for (const san of g.line) {
      let next = at.next.get(san)
      if (!next) at.next.set(san, (next = { games: 0, next: new Map() }))
      next.games++
      at = next
    }
  }
  return root
}

const START = new Chess().fen()
/** Lets the page breathe between chunks of work. */
const breathe = () => new Promise((r) => setTimeout(r))

/**
 * Every move played at least three times in the same position, however the position came about. Most played first.
 * Repeats named in `keep` stay in even when they have become rare, so a habit can be followed until it's gone.
 * `common` only follows lines that several games share move by move: a fraction of the work, and it finds nearly all of them.
 */
export async function findRepeats(games: PastGame[], opts: { keep?: Set<string>; common?: boolean; signal?: AbortSignal } = {}): Promise<Repeat[]> {
  const shared = opts.common ? countLines(games) : null
  const root: Node = { fen: START, key: positionKey(START), next: new Map() }
  const seen = new Map<string, { fen: string; visits: Visit[]; moves: Map<string, Pick<Repeat, 'opening' | 'lead'>> }>()
  let paused = performance.now()
  for (const g of [...games].sort(byTime)) {
    if (performance.now() - paused > 12) { await breathe(); opts.signal?.throwIfAborted(); paused = performance.now() }
    let node = root
    // Setting up a board is slow, so one is only made where a game leaves the known lines, and then played on.
    let board: Chess | null = null
    let lead: Repeat['lead'] = null
    let line = shared
    for (const san of g.line) {
      let step = node.next.get(san)
      if (!step) {
        board ??= new Chess(node.fen)
        let m
        try { m = board.move(san) } catch { break }
        const fen = board.fen()
        step = { node: { fen, key: positionKey(fen), next: new Map() }, uci: m.from + m.to + (m.promotion ?? '') }
        node.next.set(san, step)
      }
      if (node.fen.split(' ')[1] === g.side) {
        const at = seen.get(node.key) ?? { fen: node.fen, visits: [] as Visit[], moves: new Map<string, Pick<Repeat, 'opening' | 'lead'>>() }
        seen.set(node.key, at)
        // A position can come back within one game. It still counts as one game.
        if (at.visits.at(-1)?.id !== g.id) at.visits.push({ id: g.id, url: g.url, endTime: g.endTime, timeClass: g.timeClass, san, uci: step.uci, good: false })
        at.moves.set(step.uci, { opening: g.opening, lead })
      }
      if (line && (line = line.next.get(san)!).games < REPEATS) break
      lead = { fen: node.fen, uci: step.uci }
      node = step.node
    }
  }
  const out: Repeat[] = []
  for (const [key, { fen, visits, moves }] of seen) {
    for (const [uci, from] of moves) {
      const id = `${key}|${uci}`
      const played = visits.filter((v) => v.uci === uci)
      if (played.length && (played.length >= REPEATS || opts.keep?.has(id))) out.push({ id, fen, uci, san: played[0].san, ...from, seen: visits })
    }
  }
  const times = (r: Repeat) => r.seen.filter((v) => v.uci === r.uci).length
  return out.sort((a, b) => times(b) - times(a))
}

/** What the engine said about one repeated move, kept so the next visit doesn't have to ask again. */
export interface Check {
  cost: number
  deep?: { before: Evaluation; after: Evaluation }
  /** Win-chance points the other moves played there cost. */
  others?: Record<string, number>
}
export type Checks = Record<string, Check>

const chance = (fen: string, e: Evaluation) => (fen.split(' ')[1] === 'w' ? winChance(e.score) : 100 - winChance(e.score))

function after(fen: string, uci: string): string {
  const c = new Chess(fen)
  playUci(c, uci)
  return c.fen()
}

/** An engine to check with. One that's needed elsewhere leaves as soon as `leave` says so. */
export interface Checker extends Evaluator {
  leave?(checked: number, habits: Habit[]): boolean
}

/**
 * The costliest-looking moves are checked first, so the top habits stop changing long before the list is done.
 * This many checks in a row without a change is enough to work with them, and more while there are fewer than five.
 */
export const settledAfter = (habits: number) => (habits >= 5 ? 15 : 60)

/** Rechecks repeats with the engines and keeps the ones that really cost something. */
export async function confirmHabits(
  repeats: Repeat[], engines: Checker | Checker[],
  opts: { checks?: Checks; signal?: AbortSignal; onProgress?(done: number, habits: Habit[], checks: Checks): void; onSettled?(done: number, habits: Habit[], checks: Checks): void } = {},
): Promise<{ habits: Habit[]; checks: Checks }> {
  const old = opts.checks ?? {}
  const checks: Checks = {}
  const quick = new Map<string, Promise<Evaluation>>()
  const found = new Map<Repeat, Habit>()
  const lost = (h: Habit) => h.times * (h.mistake.before - h.mistake.after)
  const top = () => [...found.values()].sort((a, b) => lost(b) - lost(a))
  let done = 0

  /** Hands the list out to the engines, one item at a time. */
  const share = async <T>(items: T[], work: (item: T, engine: Checker) => Promise<void>) => {
    let next = 0
    await Promise.all([engines].flat().map(async (engine, i) => {
      while (next < items.length) {
        opts.signal?.throwIfAborted()
        // The first engine always stays, so nothing is left undone.
        if (i > 0 && engine.leave?.(done, top())) return
        await work(items[next++], engine)
      }
    }))
  }
  const cost = async (engine: Checker, r: Repeat, limit: Limit) => {
    const best = await engine.evaluate(r.fen, limit)
    return best.pv[0] === r.uci ? 0 : chance(r.fen, best) - chance(r.fen, await engine.evaluate(after(r.fen, r.uci), limit))
  }
  /** Judges the other moves that were played there, so it's known which games went better. */
  const judgeOthers = async (r: Repeat, check: Check, engine: Checker): Promise<Check> => {
    const { before } = check.deep!
    const others = { ...check.others }
    for (const uci of new Set(r.seen.map((v) => v.uci))) {
      if (uci === r.uci || uci in others) continue
      others[uci] = uci === before.pv[0] ? 0 : chance(r.fen, before) - chance(r.fen, await engine.evaluate(after(r.fen, uci), DEEP))
    }
    return { ...check, others }
  }

  const guess = new Map<Repeat, number>()
  let leaders = ''
  let quiet = 0
  let settled = false
  /** Counts the checks since the top habits last changed. Known answers don't say anything about what's still to come. */
  const settle = (fresh: boolean) => {
    const five = topHabits(top()).map((h) => h.id)
    const now = five.join()
    quiet = now !== leaders ? 0 : fresh ? quiet + 1 : quiet
    leaders = now
    if (settled || !five.length || quiet < settledAfter(five.length)) return
    settled = true
    opts.onSettled?.(done, top(), checks)
  }

  const look = (engine: Checker, fen: string) => {
    const key = positionKey(fen)
    if (!quick.has(key)) quick.set(key, engine.evaluate(fen, QUICK))
    return quick.get(key)!
  }
  const check = async (r: Repeat, engine: Checker) => {
    const then = after(r.fen, r.uci)
    let c = old[r.id]
    if (!c) {
      // Both sides get scored even when the engine likes the move: a shallow look sometimes calls a blunder the best move.
      c = { cost: chance(r.fen, await look(engine, r.fen)) - chance(r.fen, await look(engine, then)) }
      if (c.cost < WORTH_CHECKING) {
        await engine.newGame?.()
        c = { cost: chance(r.fen, await engine.evaluate(r.fen, SECOND)) - chance(r.fen, await engine.evaluate(then, SECOND)) }
      }
      if (c.cost >= WORTH_CHECKING) {
        // Memory from other positions shifts scores by a point or two, enough to cross the bar.
        await engine.newGame?.()
        for (const limit of [DEEP, DEEPER]) {
          const deep = { before: await engine.evaluate(r.fen, limit), after: await engine.evaluate(then, limit) }
          c = { cost: chance(r.fen, deep.before) - chance(r.fen, deep.after), deep }
          if (c.cost < HABIT_COST) break
        }
      }
    } else if (c.deep && c.cost >= HABIT_COST) c = await judgeOthers(r, c, engine)
    if (c.deep && c.cost >= HABIT_COST) found.set(r, toHabit(r, then, c))
    checks[r.id] = c
    done++
    opts.onProgress?.(done, top(), checks)
    settle(!old[r.id])
  }

  // Everything gets checked. What looks costliest at a glance goes first.
  await share(repeats, async (r, engine) => {
    const played = r.seen.filter((v) => v.uci === r.uci).length
    if (old[r.id]) return void guess.set(r, 1e6 + played)
    const rough = await cost(engine, r, GLANCE)
    guess.set(r, rough < WORTH_CHECKING ? 0 : played * Math.min(rough, 15))
  })
  await share([...repeats].sort((a, b) => guess.get(b)! - guess.get(a)!), check)
  await share([...found.keys()].filter((r) => !old[r.id]), async (r, engine) => {
    checks[r.id] = await judgeOthers(r, checks[r.id], engine)
    found.set(r, toHabit(r, after(r.fen, r.uci), checks[r.id]))
  })
  return { habits: top(), checks }
}

const round1 = (n: number) => Math.round(n * 10) / 10

function toHabit(r: Repeat, then: string, check: Check): Habit {
  const { before, after: reply } = check.deep!
  const [, side, , , , move] = r.fen.split(' ')
  const ply = (Number(move) - 1) * 2 + (side === 'w' ? 1 : 2)
  const { kind, note } = explainMistake({ fen: r.fen, uci: r.uci, bestLine: before.pv, reply: reply.pv, scoreBefore: before.score, scoreAfter: reply.score })
  const free = freePiece(r.fen, before.pv[0])
  const better = toSan(r.fen, before.pv, 6)
  return {
    id: r.id, key: positionKey(r.fen), opening: r.opening, lead: r.lead, free,
    times: r.seen.filter((v) => v.uci === r.uci).length, visits: r.seen.length,
    seen: r.seen.map((v) => ({ ...v, good: v.uci !== r.uci && accept(check.others?.[v.uci] ?? 100, true) === 'right' })),
    mistake: {
      ply, side: side as 'w' | 'b', san: r.san, uci: r.uci, bestSan: better[0], bestUci: before.pv[0],
      before: round1(chance(r.fen, before)), after: round1(chance(r.fen, reply)), kind, phase: ply <= OPENING_MOVES * 2 ? 'opening' : 'middlegame',
      spent: null, clock: null, fen: r.fen, punish: toSan(then, reply.pv, 6), better,
      note: kind !== 'positional' ? note : free ? `${better[0]} takes a free ${free}.` : `No piece is lost at once, but ${better[0]} keeps a ${check.cost < 10 ? 'better' : 'much better'} position.`,
    },
  }
}
