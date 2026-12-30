import { Chess, type Move } from 'chess.js'
import type { GameDetail, GameMeta, GameSummary, How, Mistake, Phase, RawGame, Side, SideStats, Verdict, What } from './types.ts'
import type { Evaluation, Limit } from './uci.ts'
import { MATE, mean, moveAccuracy, winChance } from './score.ts'
import { explainMistake, other, toSan } from './tactics.ts'
import { toMeta } from './games.ts'

/** Bump when stored results are no longer comparable, so old ones get re-analysed. */
export const ANALYSIS_VERSION = 1

/** Win-chance points lost on one move. */
export const INACCURACY = 5
export const MISTAKE = 10
export const BLUNDER = 20

/** Rushed: 5 seconds or less with more than half the starting time left. */
export const RUSHED_SECONDS = 5
export const RUSHED_CLOCK_SHARE = 0.5
/** Time trouble: under a tenth of the starting time, and never less than 10 seconds. */
export const TIME_TROUBLE_SHARE = 0.1
/** "Held a win": +2 or better after one of your own moves. */
export const HELD_WIN_CP = 200
/** Win chance that counts as "still in the game". */
export const EVEN = 45
export const PLAYABLE = 40
export const OPENING_MOVES = 10

export const FAST_LIMIT: Limit = { depth: 12, nodes: 600_000 }

export interface Evaluator {
  evaluate(fen: string, limit: Limit): Promise<Evaluation>
  /** Clears what the engine remembers from earlier positions. */
  newGame?(): Promise<void>
}

export interface ParsedGame {
  moves: Move[]
  /** fens[0] is the start position, fens[i] the position after ply i. */
  fens: string[]
  clocks: (number | null)[]
}

export function parseGame(pgn: string): ParsedGame {
  const chess = new Chess()
  chess.loadPgn(pgn)
  const moves = chess.history({ verbose: true })
  const fens = moves.length ? [moves[0].before, ...moves.map((m) => m.after)] : [chess.fen()]
  const comments = new Map(chess.getComments().map((c) => [c.fen, c.comment]))
  const clocks = moves.map((m) => {
    const t = /%clk (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(comments.get(m.after) ?? '')
    return t ? Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]) : null
  })
  return { moves, fens, clocks }
}

/** Finished positions have no engine line, so score them directly. */
function terminalScore(fen: string): Evaluation | null {
  const chess = new Chess(fen)
  if (chess.isCheckmate()) return { score: chess.turn() === 'w' ? -MATE : MATE, pv: [], depth: 0 }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { score: 0, pv: [], depth: 0 }
  return null
}

export async function evaluateGame(
  fens: string[],
  engine: Evaluator,
  opts: { limit?: Limit; cache?: Map<string, Evaluation>; signal?: AbortSignal } = {},
): Promise<Evaluation[]> {
  const out: Evaluation[] = []
  for (let i = 0; i < fens.length; i++) {
    opts.signal?.throwIfAborted()
    // Early positions repeat constantly across one player's games.
    const key = i <= 16 ? fens[i] : null
    let ev = (key && opts.cache?.get(key)) || terminalScore(fens[i])
    if (!ev) {
      ev = await engine.evaluate(fens[i], opts.limit ?? FAST_LIMIT)
      if (key) opts.cache?.set(key, ev)
    }
    out.push(ev)
  }
  return out
}

function phaseOf(fen: string, ply: number): Phase {
  const pieces = fen.split(' ')[0].replace(/[^nbrqNBRQ]/g, '').length
  if (pieces <= 6) return 'endgame'
  return ply <= OPENING_MOVES * 2 ? 'opening' : 'middlegame'
}

const emptyStats = (): SideStats => ({
  moves: 0, accuracy: 0, inaccuracies: 0, mistakes: 0, blunders: 0, hung: 0, tactics: 0,
  rushedBlunders: 0, timeTroubleBlunders: 0,
  fastMoves: 0, fastBlunders: 0, slowMoves: 0, slowBlunders: 0,
  openingLoss: 0, openingMoves: 0, endgameLoss: 0, endgameMoves: 0,
  heldWin: false, times: [],
})

export const isRushed = (base: number, m: { spent: number | null; clock: number | null }) =>
  base > 0 && m.spent !== null && m.clock !== null && m.spent <= RUSHED_SECONDS && m.clock > base * RUSHED_CLOCK_SHARE

export const inTimeTrouble = (base: number, clock: number | null) =>
  base > 0 && clock !== null && clock < Math.max(10, base * TIME_TROUBLE_SHARE)

/** Turns engine scores into per-move mistakes, per-side stats and the reason a loss was lost. */
export function interpret(meta: GameMeta, game: ParsedGame, evals: Evaluation[]): { summary: GameSummary; detail: GameDetail } {
  const { moves, fens, clocks } = game
  const stats: Record<Side, SideStats> = { w: emptyStats(), b: emptyStats() }
  const accuracies: Record<Side, number[]> = { w: [], b: [] }
  const errors: Record<Side, Mistake[]> = { w: [], b: [] }
  const whiteWin = evals.map((e) => winChance(e.score))
  const chanceFor = (side: Side, i: number) => (side === 'w' ? whiteWin[i] : 100 - whiteWin[i])

  const timing: { spent: number | null; clock: number | null }[] = []
  const describe = (ply: number): Mistake => {
    const i = ply - 1
    const move = moves[i]
    const side = move.color as Side
    const uci = move.from + move.to + (move.promotion ?? '')
    const bestLine = evals[i].pv
    const reply = evals[ply].pv
    const { kind, note } = explainMistake({ fen: fens[i], uci, bestLine, reply, scoreBefore: evals[i].score, scoreAfter: evals[ply].score })
    return {
      ply, side, san: move.san, uci,
      bestSan: toSan(fens[i], bestLine, 1)[0] ?? '', bestUci: bestLine[0] ?? '',
      before: round1(chanceFor(side, i)), after: round1(chanceFor(side, ply)),
      kind, phase: phaseOf(fens[i], ply), ...timing[i], fen: fens[i],
      punish: toSan(fens[ply], reply, 6), better: toSan(fens[i], bestLine, 6), note,
    }
  }

  moves.forEach((move, i) => {
    const ply = i + 1
    const side = move.color as Side
    const s = stats[side]
    const before = chanceFor(side, i)
    const after = chanceFor(side, ply)
    const drop = Math.max(0, before - after)
    const phase = phaseOf(fens[i], ply)
    const clock = meta.base ? (i >= 2 ? clocks[i - 2] : meta.base) : null
    const left = clocks[i]
    const spent = clock !== null && left !== null ? Math.max(0, Math.round((clock + meta.inc - left) * 10) / 10) : null
    const blunder = drop >= BLUNDER

    s.moves++
    accuracies[side].push(moveAccuracy(drop))
    if (spent !== null) s.times.push(spent)
    if (blunder) s.blunders++
    else if (drop >= MISTAKE) s.mistakes++
    else if (drop >= INACCURACY) s.inaccuracies++
    if (phase === 'opening') { s.openingLoss += drop; s.openingMoves++ }
    if (phase === 'endgame') { s.endgameLoss += drop; s.endgameMoves++ }
    if (spent !== null && phase !== 'opening') {
      const fast = spent <= RUSHED_SECONDS
      s[fast ? 'fastMoves' : 'slowMoves']++
      if (blunder) s[fast ? 'fastBlunders' : 'slowBlunders']++
    }
    if (evals[ply].score * (side === 'w' ? 1 : -1) >= HELD_WIN_CP) s.heldWin = true

    timing.push({ spent, clock })
    if (drop < MISTAKE) return
    const error = describe(ply)
    if (error.kind === 'hung') s.hung++
    if (error.kind === 'allowed-tactic' || error.kind === 'missed-tactic') s.tactics++
    if (blunder && isRushed(meta.base, { spent, clock })) s.rushedBlunders++
    if (blunder && inTimeTrouble(meta.base, clock)) s.timeTroubleBlunders++
    errors[side].push(error)
  })

  for (const side of ['w', 'b'] as const) {
    const s = stats[side]
    s.accuracy = round1(mean(accuracies[side]))
    s.openingLoss = round1(s.openingLoss)
    s.endgameLoss = round1(s.endgameLoss)
  }

  const you = stats[meta.side]
  const chances = whiteWin.map((_, i) => chanceFor(meta.side, i))
  const loss = meta.result === 'loss' ? explainLoss(meta, chances, errors[meta.side], you.heldWin, moves, clocks) : null
  // A slow slide can be decided by a slip too small to count as a mistake. Keep it, so it can still be opened and trained.
  if (loss?.ply && !errors[meta.side].some((e) => e.ply === loss.ply)) {
    errors[meta.side].push(describe(loss.ply))
    errors[meta.side].sort((a, b) => a.ply - b.ply)
  }
  return {
    summary: {
      ...meta,
      version: ANALYSIS_VERSION,
      plies: moves.length,
      you_: you,
      opp_: stats[other(meta.side)],
      loss,
      errors: errors[meta.side],
    },
    detail: {
      id: meta.id,
      sans: moves.map((m) => m.san),
      scores: evals.map((e) => e.score),
      best: evals.map((e) => e.pv[0] ?? ''),
      clocks,
      oppErrors: errors[other(meta.side)],
    },
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * Finds the deciding move: the biggest drop after which the player never got back to an even game.
 * Then labels WHAT it was and HOW it came about.
 */
export function explainLoss(
  meta: GameMeta, chances: number[], errors: Mistake[], heldWin: boolean,
  moves: { color: string }[], clocks: (number | null)[],
): Verdict {
  const last = chances.length - 1
  const onTime = meta.ending === 'timeout'
  if (chances[last] >= PLAYABLE) {
    return { what: 'none', how: onTime ? 'time' : heldWin ? 'thrown' : 'none', ply: null, heldWin }
  }

  let lastEven = 0
  for (let i = 0; i < moves.length; i++) if (moves[i].color === meta.side && chances[i] >= EVEN) lastEven = i
  let ply = 0
  let worst = -1
  for (let i = lastEven; i < moves.length; i++) {
    if (moves[i].color !== meta.side) continue
    const drop = chances[i] - chances[i + 1]
    if (drop > worst) { worst = drop; ply = i + 1 }
  }

  const error = errors.find((e) => e.ply === ply)
  const clock = meta.base ? (ply >= 3 ? clocks[ply - 3] : meta.base) : null
  let what: What = 'outplayed'
  if (error) {
    if (error.kind === 'hung') what = 'hung'
    else if (error.phase !== 'middlegame') what = error.phase
    else if (error.kind !== 'positional') what = 'tactic'
  }
  let how: How = 'none'
  if (onTime || inTimeTrouble(meta.base, clock)) how = 'time'
  else if (error && worst >= BLUNDER && isRushed(meta.base, error)) how = 'rushed'
  else if (heldWin) how = 'thrown'
  return { what, how, ply: ply || null, heldWin }
}

export async function analyzeGame(
  raw: RawGame, username: string, engine: Evaluator,
  opts: { limit?: Limit; cache?: Map<string, Evaluation>; signal?: AbortSignal } = {},
) {
  const game = parseGame(raw.pgn!)
  const evals = await evaluateGame(game.fens, engine, opts)
  return interpret(toMeta(raw, username), game, evals)
}
