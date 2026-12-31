import { Chess } from 'chess.js'
import { HABIT_RIGHT } from './accept.ts'
import { DEEP, HABIT_COST, type Habit } from './habits.ts'
import { groupBy, type PastGame } from './history.ts'
import { nextMoves, startingWith, type MoveStats } from './tree.ts'
import { EARLY_SIGN } from './report.ts'
import { openingHabits, type OpeningStats } from './repertoire.ts'
import { winChance } from './score.ts'
import { explainMistake } from './tactics.ts'
import { positionKey } from './training.ts'
import type { Side } from './types.ts'
import type { Evaluation, Limit } from './uci.ts'

/** A move a lesson asks for, with what the player did there so far. */
export interface Step {
  /** Half-moves played before it. */
  ply: number
  /** Position key, shared with training progress. */
  key: string
  san: string
  uci: string
  /**
   * `fix`: the player keeps playing a costly move here. `settle`: they've found the right move before, but mostly play others.
   * `new`: they've never played it here.
   */
  kind: 'fix' | 'settle' | 'new'
  /** Real games that got here, and in how many of them this move was played. */
  games: number
  played: number
  /** Points of win chance lost here on average. Missing for repeated mistakes and where fewer than three games got here. */
  lost?: number
  /** The move that cost the most here, in how many of those games, its cost in points of win chance, and what it does wrong. */
  instead?: { san: string; uci: string; games: number; cost: number; note: string }
  /** Other moves the player knows that are just as good. */
  also?: string[]
}

/** A reply the player does worse against than in the rest of the opening. Percentages are games won. */
export interface Hard { ply: number; san: string; games: number; won: number; usual: number }

/** One path through the opening. The moves that aren't steps are ones the player already plays well, and the other side's. */
export interface Branch {
  moves: { san: string; uci: string }[]
  steps: Step[]
  hard?: Hard
}

export interface Lesson {
  branches: Branch[]
  /** Positions the player already plays well, which the lesson leaves out. */
  fine: number
}

/** The look that also double-checks moves for the repeated mistakes. */
export const LESSON_LIMIT: Limit = { depth: 15, nodes: 1_000_000 }
/** The first two moves choose the opening. */
const CHOICE = 2
/** Fewer games than this say nothing about a position. */
const REACHED = 3
/** The most reached positions, which is where a better move pays off most. */
const POSITIONS = 24
/** Of the moves played in one position, the most common ones. */
const TRIES = 4
/** A position that costs less than this on average is played well enough. */
const FINE = 2
/** How far below the rest of the opening a reply has to be, in percent of games won, and in standard errors. */
const HARD = 8
const SURE = 1.3
/** Paths in one lesson. With only a few mistakes to fix, it goes on from where the player's games run out. */
const BRANCHES = 5
const AT_LEAST = 2

interface Found { path: string[]; fen: string; step: Step; total: number; hard?: Hard; checked?: boolean }
/** The end of a path the player knows. */
interface End { path: string[]; pool: PastGame[]; hard?: Hard }
interface Engine { evaluate(fen: string, limit: Limit): Promise<Evaluation> }

const after = (fen: string, move: string) => {
  const c = new Chess(fen)
  const m = c.move(/^[a-h][1-8][a-h][1-8]/.test(move) ? { from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] } : move)
  return { fen: c.fen(), san: m.san, uci: m.from + m.to + (m.promotion ?? ''), over: c.isGameOver() }
}
const fenAt = (path: string[]) => { const c = new Chess(); for (const san of path) c.move(san); return c.fen() }
const explain = (fen: string, uci: string, best: Evaluation, then: Evaluation, cost: number) => {
  const { note } = explainMistake({ fen, uci, bestLine: best.pv, reply: then.pv, scoreBefore: best.score, scoreAfter: then.score })
  return cost < 10 ? note.replace('much better', 'better') : note
}
const hardness = (h: Hard) => h.games * (h.usual - h.won)

/**
 * The lesson for an opening: only what the player doesn't do well yet. It goes through the positions they really reach, most reached first,
 * and keeps the ones where they lose win chance. `learned` holds the positions of earlier lessons.
 */
export async function buildLesson(
  row: Pick<OpeningStats, 'name' | 'side'>, games: PastGame[], engine: Engine,
  opts: { habits?: Habit[]; learned?: Set<string>; signal?: AbortSignal; onLook?(done: number, total: number): void } = {},
): Promise<Lesson> {
  const { side } = row
  const chance = (e: Evaluation) => (side === 'w' ? winChance(e.score) : 100 - winChance(e.score))
  const won = (of: PastGame[]) => (100 * of.filter((g) => g.result === 'win').length) / of.length
  const learned = opts.learned ?? new Set<string>()
  const habits = new Map((opts.habits ?? []).map((h) => [h.id, h]))
  const look = (fen: string, limit = LESSON_LIMIT) => { opts.signal?.throwIfAborted(); return engine.evaluate(fen, limit) }
  /** What each move costs against the best one. */
  const judge = async (fen: string, played: MoveStats[]) => {
    const best = await look(fen)
    const moves: (MoveStats & { uci: string; cost: number })[] = []
    for (const m of played) {
      const next = after(fen, m.san)
      const known = habits.get(`${positionKey(fen)}|${next.uci}`)?.mistake
      const cost = known ? known.before - known.after : next.uci === best.pv[0] || next.over ? 0 : Math.max(0, chance(best) - chance(await look(next.fen)))
      moves.push({ ...m, uci: next.uci, cost })
    }
    const seen = moves.reduce((n, m) => n + m.games, 0)
    return { best, moves, lost: seen ? moves.reduce((n, m) => n + m.games * m.cost, 0) / seen : 0 }
  }
  const settled = ({ moves, lost }: Awaited<ReturnType<typeof judge>>, pool: PastGame[], ply: number) => {
    const total = pool.filter((g) => g.line[ply]).length
    const cost = new Map(moves.map((m) => [m.san, m.cost]))
    const latest = pool.filter((g) => g.line[ply]).sort((a, b) => b.endTime - a.endTime).slice(0, REACHED)
    if (moves.some((m) => m.games >= REACHED && m.cost >= HABIT_COST) && !latest.every((g) => (cost.get(g.line[ply]) ?? HABIT_COST) <= HABIT_RIGHT)) return false
    // A sound move that's played most of the time is the player's choice, even when the engine likes another one better.
    return lost < FINE || (moves[0].games * 2 >= total && moves[0].cost < HABIT_COST) || latest.every((g) => (cost.get(g.line[ply]) ?? HABIT_COST) <= HABIT_RIGHT)
  }

  const found: Found[] = []
  const ends: End[] = []
  const seen = new Set<string>()
  let fine = 0

  // Repeated mistakes have had a deeper look already.
  for (const h of openingHabits(row, opts.habits ?? [])) {
    const { mistake: m } = h
    if (m.ply <= 2 * CHOICE || learned.has(h.key) || seen.has(h.key)) continue
    const ids = new Set(h.seen.map((v) => v.id))
    const paths = groupBy(games.filter((g) => ids.has(g.id)).map((g) => g.line.slice(0, m.ply - 1)).filter((p) => p.length === m.ply - 1), (p) => p.join(' '))
    const path = [...paths.values()].sort((a, b) => b.length - a.length)[0]?.[0]
    if (!path || positionKey(fenAt(path)) !== h.key) continue
    seen.add(h.key)
    const cost = m.before - m.after
    found.push({
      path, fen: m.fen, total: h.times * cost, checked: true,
      step: {
        ply: path.length, key: h.key, san: m.bestSan, uci: m.bestUci, kind: 'fix', games: h.visits, played: h.seen.filter((v) => v.uci === m.bestUci).length,
        instead: { san: m.san, uci: m.uci, games: h.times, cost: Math.round(cost), note: m.note },
      },
    })
  }

  const usual = won(games)
  const isHard = (w: number, n: number) => n >= EARLY_SIGN && usual - w >= Math.max(HARD, SURE * Math.sqrt((usual * (100 - usual)) / n))
  const open: End[] = []
  /** Every reply the other side has played often enough leads to the next position to look at. */
  const replies = (path: string[], pool: PastGame[], hard?: Hard) => {
    let more = false
    for (const r of nextMoves(pool, path.length)) {
      if (r.games < REACHED) break
      const next = [...path, r.san]
      const of = startingWith(pool, next)
      const w = won(of)
      more = true
      open.push({ path: next, pool: of, hard: path.length >= 2 && isHard(w, of.length) && (!hard || w < hard.won - HARD) ? { ply: path.length, san: r.san, games: r.games, won: Math.round(w), usual: Math.round(usual) } : hard })
    }
    if (!more && path.length >= 2 * CHOICE) ends.push({ path, pool, hard })
  }
  if (side === 'w') open.push({ path: [], pool: games })
  else replies([], games)
  let looked = 0
  while (open.length && looked < POSITIONS) {
    open.sort((a, b) => b.pool.length - a.pool.length)
    const { path, pool, hard } = open.shift()!
    const played = nextMoves(pool, path.length)
    const total = played.reduce((n, m) => n + m.games, 0)
    const next = (san: string) => replies([...path, san], startingWith(pool, [...path, san]), hard)
    if (Math.floor(path.length / 2) < CHOICE) { for (const m of played) if (m.games >= REACHED) next(m.san); continue }
    if (total < REACHED) { ends.push({ path: path.slice(0, -1), pool, hard }); continue }
    looked++
    opts.onLook?.(looked, POSITIONS)
    const fen = fenAt(path)
    const key = positionKey(fen)
    const judged = await judge(fen, played.slice(0, TRIES))
    for (const m of judged.moves) if (m.cost < HABIT_COST) next(m.san)
    if (seen.has(key)) continue
    seen.add(key)
    if (learned.has(key)) continue
    if (settled(judged, pool, path.length)) { fine++; continue }
    const top = after(fen, judged.best.pv[0])
    const worst = [...judged.moves].sort((a, b) => b.games * b.cost - a.games * a.cost)[0]
    found.push({
      path, fen, hard, total: judged.lost * total,
      step: {
        ply: path.length, key, san: top.san, uci: top.uci, kind: 'new', games: total, played: 0, lost: Math.round(judged.lost),
        instead: { san: worst.san, uci: worst.uci, games: worst.games, cost: worst.cost, note: '' },
        also: judged.moves.filter((m) => m.uci !== top.uci && m.cost <= HABIT_RIGHT).map((m) => m.uci),
      },
    })
  }

  /** A deeper look at the best move and the one played instead. False when the mistake doesn't hold up. */
  const confirm = async (f: Found): Promise<boolean> => {
    const { step } = f
    if (f.checked) return true
    const best = await look(f.fen, DEEP)
    const bad = step.instead!
    if (best.pv[0] === bad.uci) return false
    const reply = await look(after(f.fen, bad.uci).fen, DEEP)
    const cost = chance(best) - chance(reply)
    if (cost < HABIT_COST) return false
    const top = after(f.fen, best.pv[0])
    const pool = startingWith(games, f.path)
    step.also = step.also!.filter((uci) => uci !== top.uci)
    step.san = top.san
    step.uci = top.uci
    step.played = pool.filter((g) => g.line[step.ply] === top.san).length
    step.kind = bad.games >= REACHED ? 'fix' : step.played ? 'settle' : 'new'
    step.instead = { ...bad, cost: Math.round(cost), note: explain(f.fen, bad.uci, best, reply, cost) }
    return true
  }

  const branches: Branch[] = []
  const taught = new Set<string>()
  const start = (path: string[]): Branch => {
    const c = new Chess()
    return { moves: path.map((san) => { const m = c.move(san); return { san: m.san, uci: m.from + m.to + (m.promotion ?? '') } }), steps: [] }
  }
  /**
   * Follows the player's games from here: the other side's usual reply, then the player's move, until there's one to learn.
   * Where the games run out, `beyond` allows one more reply by the engine.
   */
  const goOn = async (b: Branch, beyond: boolean): Promise<void> => {
    let path = b.moves.map((m) => m.san)
    for (let tries = 0; tries < 5; tries++) {
      const fen = fenAt(path)
      const common = nextMoves(startingWith(games, path), path.length)[0]
      if (!common && !beyond) return
      const theirs = common?.san ?? (await look(fen)).pv[0]
      if (!theirs) return
      const reply = after(fen, theirs)
      if (reply.over) return
      path = [...path, reply.san]
      const key = positionKey(reply.fen)
      if (taught.has(key) || found.some((f) => f.step.key === key)) return
      const played = nextMoves(startingWith(games, path), path.length)
      const { best, moves } = await judge(reply.fen, played.slice(0, TRIES))
      if (!best.pv[0]) return
      const known = moves[0]?.cost < HABIT_COST
      const pick = after(reply.fen, known ? moves[0].san : best.pv[0])
      path = [...path, pick.san]
      b.moves.push({ san: reply.san, uci: reply.uci }, { san: pick.san, uci: pick.uci })
      if (pick.over) return
      // Taking back is nothing to learn.
      if (known || learned.has(key) || (reply.san.includes('x') && pick.san.includes('x') && reply.uci.slice(2, 4) === pick.uci.slice(2, 4))) continue
      taught.add(key)
      const total = played.reduce((n, m) => n + m.games, 0)
      const times = played.find((m) => m.san === pick.san)?.games ?? 0
      const bad = moves[0]
      const then = bad && await look(after(reply.fen, bad.uci).fen)
      b.steps.push({
        ply: path.length - 1, key, san: pick.san, uci: pick.uci, kind: times ? 'settle' : 'new', games: total, played: times,
        also: moves.filter((m) => m.uci !== pick.uci && m.cost <= HABIT_RIGHT).map((m) => m.uci),
        ...(bad && { instead: { san: bad.san, uci: bad.uci, games: bad.games, cost: Math.round(bad.cost), note: explain(reply.fen, bad.uci, best, then, bad.cost) } }),
      })
      return
    }
  }
  const add = async (f: Found): Promise<boolean> => {
    if (taught.has(f.step.key) || !(await confirm(f))) return false
    taught.add(f.step.key)
    const b = start([...f.path, f.step.san])
    b.steps.push(f.step)
    if (f.hard) b.hard = f.hard
    branches.push(b)
    await goOn(b, false)
    trim(b)
    return true
  }
  const addEnd = async (e: End): Promise<boolean> => {
    const b = start(e.path)
    if (e.hard) b.hard = e.hard
    await goOn(b, true)
    trim(b)
    if (b.steps.length) branches.push(b)
    return b.steps.length > 0
  }

  found.sort((a, b) => b.total - a.total)
  // One place is kept for the reply that gives the most trouble, unless a bigger mistake is on that path anyway.
  const troubles = [...found, ...ends].filter((x) => x.hard).sort((a, b) => hardness(b.hard!) - hardness(a.hard!) || Number('step' in b) - Number('step' in a))
  for (const f of found) if (branches.length < BRANCHES - 1) await add(f)
  if (!branches.some((b) => b.hard)) for (const t of troubles.slice(0, 3)) if ('step' in t ? await add(t) : await addEnd(t)) break
  for (const f of found) if (branches.length < BRANCHES) await add(f)
  ends.sort((a, b) => b.pool.length - a.pool.length)
  for (const e of ends.slice(0, 6)) if (branches.length < AT_LEAST) await addEnd(e)
  return { branches, fine }
}

/** A path ends with the last move to learn. */
const trim = (b: Branch) => { b.moves.length = b.steps.length ? b.steps.at(-1)!.ply + 1 : 0 }

export const stepsOf = (l: Lesson) => l.branches.flatMap((b) => b.steps)

/** What's been learned: the good moves by position. */
export type Taught = Record<string, string[]>
export const taughtIn = (l: Lesson): Taught => Object.fromEntries(stepsOf(l).map((s) => [s.key, [s.uci, ...(s.also ?? [])]]))

/** Whether a game got past every learned position with a good move. */
export function heldUp(taught: Taught, side: Side, line: string[]): boolean {
  const c = new Chess()
  return line.every((san) => {
    const good = c.turn() === side ? taught[positionKey(c.fen())] : undefined
    const m = c.move(san)
    return !good || good.includes(m.from + m.to + (m.promotion ?? ''))
  })
}

/** The lesson without what's been learned in another one. */
export function without(l: Lesson, learned: Set<string>): Lesson {
  const branches = l.branches.map((b) => ({ ...b, steps: b.steps.filter((s) => !learned.has(s.key)) })).filter((b) => b.steps.length)
  return { ...l, branches: branches.map((b) => ({ ...b, moves: b.moves.slice(0, b.steps.at(-1)!.ply + 1) })) }
}
