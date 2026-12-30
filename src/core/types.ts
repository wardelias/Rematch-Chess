export type Side = 'w' | 'b'
export type TimeClass = 'rapid' | 'blitz' | 'bullet' | 'daily'
export type Result = 'win' | 'loss' | 'draw'
export type Phase = 'opening' | 'middlegame' | 'endgame'

/** What went wrong on a single move. */
export type MistakeKind = 'hung' | 'allowed-tactic' | 'missed-tactic' | 'positional'

/** WHAT decided a lost game. `none` means the position was still playable when the game ended. */
export type What = 'hung' | 'tactic' | 'opening' | 'endgame' | 'outplayed' | 'none'

/** HOW it happened. */
export type How = 'rushed' | 'time' | 'thrown' | 'none'

/** The fields we use from a chess.com monthly archive entry. */
export interface RawGame {
  url: string
  uuid: string
  pgn?: string
  time_control: string
  time_class: string
  end_time: number
  rated: boolean
  rules: string
  eco?: string
  white: RawPlayer
  black: RawPlayer
}
export interface RawPlayer {
  username: string
  rating: number
  result: string
}

export interface GameMeta {
  id: string
  url: string
  side: Side
  you: number
  opponent: { name: string; rating: number }
  result: Result
  /** chess.com's result code for the side that did not win, e.g. `resigned`. */
  ending: string
  timeClass: TimeClass
  /** Seconds on the clock at the start and added per move. `base` is 0 for daily games. */
  base: number
  inc: number
  endTime: number
  opening: string
}

export interface Mistake {
  ply: number
  side: Side
  san: string
  uci: string
  bestSan: string
  bestUci: string
  /** Win chance, 0-100, for the side that moved, before and after the move. */
  before: number
  after: number
  kind: MistakeKind
  phase: Phase
  /** Seconds spent on the move and left before it; null when the game has no clock. */
  spent: number | null
  clock: number | null
  fen: string
  /** Best play after the mistake, and what should have been played instead (SAN). */
  punish: string[]
  better: string[]
  /** One plain sentence saying what the move did. */
  note: string
}

export interface SideStats {
  moves: number
  accuracy: number
  inaccuracies: number
  mistakes: number
  blunders: number
  hung: number
  tactics: number
  rushedBlunders: number
  timeTroubleBlunders: number
  /** Blunders and moves split by speed, ignoring the opening. */
  fastMoves: number
  fastBlunders: number
  slowMoves: number
  slowBlunders: number
  /** Win chance given away in each phase, and how many moves that covers. */
  openingLoss: number
  openingMoves: number
  endgameLoss: number
  endgameMoves: number
  /** Held an advantage of +2 or better after one of their own moves. */
  heldWin: boolean
  /** Seconds spent per move. */
  times: number[]
}

export interface Verdict {
  what: What
  how: How
  /** Ply of the deciding move, or null when there was none. */
  ply: number | null
  /** The player had held +2 or better, whatever `how` ended up being. */
  heldWin: boolean
}

/** Everything the report needs about one analysed game. */
export interface GameSummary extends GameMeta {
  version: number
  plies: number
  you_: SideStats
  opp_: SideStats
  loss: Verdict | null
  /** The player's own mistakes and blunders. */
  errors: Mistake[]
}

/** Move-by-move detail, loaded only when a game is opened. */
export interface GameDetail {
  id: string
  sans: string[]
  /** Engine score after each ply, White's view; index 0 is the start position. See score.ts. */
  scores: number[]
  /** Engine's preferred move (UCI) in each position. */
  best: string[]
  clocks: (number | null)[]
  /** The opponent's mistakes, for the review page. */
  oppErrors: Mistake[]
}
