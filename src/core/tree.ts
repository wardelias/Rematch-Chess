import { groupBy, type PastGame } from './history.ts'
import type { Result } from './types.ts'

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
