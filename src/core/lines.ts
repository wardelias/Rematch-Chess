import { Chess } from 'chess.js'
import { DEEP, HABIT_COST, type Habit } from './habits.ts'
import { groupBy, type PastGame } from './history.ts'
import { winChance } from './score.ts'
import { positionKey } from './training.ts'
import type { Result, Side } from './types.ts'
import type { Evaluation, Limit } from './uci.ts'

type Played = Pick<PastGame, 'line' | 'result'>

/** One move in the tree: how often it was played there, and how those games went for the player. */
export interface MoveStats { san: string; games: number; win: number; draw: number; loss: number }

/** The games that began with exactly these moves. */
export const startingWith = <T extends { line: string[] }>(games: T[], path: string[]) => games.filter((g) => path.every((san, i) => g.line[i] === san))

/** What was played next in games that share their first `ply` moves, most played first. */
export function nextMoves(games: Played[], ply: number): MoveStats[] {
  const count = (of: Played[], r: Result) => of.filter((g) => g.result === r).length
  return [...groupBy(games.filter((g) => g.line[ply]), (g) => g.line[ply])]
    .map(([san, of]) => ({ san, games: of.length, win: count(of, 'win'), draw: count(of, 'draw'), loss: count(of, 'loss') }))
    .sort((a, b) => b.games - a.games || a.san.localeCompare(b.san))
}

/** The moves nearly all games share. The tree opens there, because that's where the choices begin. */
export function sharedMoves(games: Played[]): string[] {
  const path: string[] = []
  for (let at = games; ;) {
    const top = nextMoves(at, path.length)[0]
    if (!top || top.games < at.length * 0.9 || top.games < 2) return path
    at = at.filter((g) => g.line[path.length] === top.san)
    path.push(top.san)
  }
}

/** One move of a line to learn, for either side. */
export interface LineMove {
  san: string
  uci: string
  /** `games`: from the player's own games. `engine`: the engine's choice. */
  from: 'games' | 'engine'
  /** How often it was played here, out of the games that got here. */
  games: number
  of: number
  /** The player's usual move here, when it costs too much to teach. `cost` is in points of win chance. */
  instead?: { san: string; cost: number }
}

/** A line has eight moves by the player, and up to ten as long as their games go that far. */
const SHORT = 8
const LONG = 10
/** Fewer games than this don't make a move usual. */
const USUAL = 3
/** The first two moves choose the opening, so they're only replaced when they're really bad. */
const CHOICE = 2
const CHOICE_COST = 10
/** The look that also double-checks moves for the repeated mistakes. A line takes about 25 of them. */
export const LINE_LIMIT: Limit = { depth: 15, nodes: 1_000_000 }

const after = (fen: string, move: string) => {
  const c = new Chess(fen)
  const m = c.move(/^[a-h][1-8][a-h][1-8]/.test(move) ? { from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] } : move)
  return { fen: c.fen(), san: m.san, uci: m.from + m.to + (m.promotion ?? ''), over: c.isGameOver() }
}

/**
 * The line to learn for an opening. The player's side gets their own usual moves where the engine finds them sound, and its best move where not.
 * The other side plays what the player meets most. Where the games run out, the engine plays both.
 */
export async function buildLine(
  games: PastGame[], side: Side, engine: { evaluate(fen: string, limit: Limit): Promise<Evaluation> },
  opts: { habits?: Habit[]; signal?: AbortSignal; onMove?(done: number, total: number): void } = {},
): Promise<LineMove[]> {
  const known = new Map((opts.habits ?? []).map((h) => [h.id, h.mistake]))
  const chance = (e: Evaluation) => (side === 'w' ? winChance(e.score) : 100 - winChance(e.score))
  const line: LineMove[] = []
  let fen = new Chess().fen()
  let pool = games
  let mine = 0
  for (;;) {
    const yours = fen.split(' ')[1] === side
    if (mine >= LONG || (mine >= SHORT && pool.length < USUAL)) break
    opts.signal?.throwIfAborted()
    const usual = nextMoves(pool, line.length).filter((m) => m.games >= USUAL)
    let pick: { san: string; uci: string; fen: string; over: boolean } | null = null
    let from: LineMove['from'] = 'games'
    let instead: LineMove['instead']
    if (!yours && usual[0]) pick = after(fen, usual[0].san)
    if (!pick) {
      const best = await engine.evaluate(fen, LINE_LIMIT)
      let answer = best.pv[0]
      for (const m of yours ? usual.slice(0, 3) : []) {
        const next = after(fen, m.san)
        // A repeated mistake has had a deeper look already.
        const mistake = mine >= CHOICE ? known.get(`${positionKey(fen)}|${next.uci}`) : undefined
        if (mistake && m === usual[0]) answer = mistake.bestUci
        const most = mine < CHOICE ? CHOICE_COST : HABIT_COST
        let cost = mistake ? mistake.before - mistake.after : next.uci === best.pv[0] || next.over ? 0 : chance(best) - chance(await engine.evaluate(next.fen, LINE_LIMIT))
        // A move the player knows is only swapped when a deeper look agrees.
        if (!mistake && cost >= most) {
          const deep = await engine.evaluate(fen, DEEP)
          cost = next.uci === deep.pv[0] ? 0 : chance(deep) - chance(await engine.evaluate(next.fen, DEEP))
          if (m === usual[0]) answer = deep.pv[0]
        }
        if (cost < most) { pick = next; break }
        if (m === usual[0]) instead = { san: m.san, cost: Math.round(cost) }
      }
      if (!pick) { pick = after(fen, answer); from = 'engine' }
    }
    const of = pool.filter((g) => g.line[line.length]).length
    pool = pool.filter((g) => g.line[line.length] === pick.san)
    line.push({ san: pick.san, uci: pick.uci, from, games: pool.length, of, ...(instead && { instead }) })
    fen = pick.fen
    if (yours) {
      mine++
      opts.onMove?.(mine, SHORT)
    }
    if (pick.over) break
  }
  // Ends on a move by the player: there's nothing to learn in one by the other side.
  while (line.length && (line.length % 2 === 1) !== (side === 'w')) line.pop()
  return line
}

/** A variation can have the very line of its opening. Learning one is learning both. */
export const sameLine = (a?: Pick<LineMove, 'san'>[], b?: Pick<LineMove, 'san'>[]) => Boolean(a && b && a.length === b.length && a.every((m, i) => m.san === b[i].san))

/** A game that leaves the line sooner says little about it. */
export const FOLLOWED = 4

/** Whether the player played the line's moves for as long as the opponent did, and at least four of them. */
export function keptTo(line: Pick<LineMove, 'san'>[], side: Side, played: string[]): boolean {
  const left = line.findIndex((m, i) => played[i] !== m.san)
  const until = left < 0 ? line.length : left
  const mine = side === 'w' ? Math.ceil(until / 2) : Math.floor(until / 2)
  // A game that ended inside the line never left it.
  return mine >= FOLLOWED && (left < 0 || played[left] === undefined || (left % 2 === 0) !== (side === 'w'))
}
