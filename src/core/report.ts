import type { GameSummary, How, SideStats, What } from './types.ts'
import { mean, median } from './score.ts'

/** Below this many games, a finding is shown as an early sign and can't be the headline. */
export const EARLY_SIGN = 10

export interface Example {
  game: GameSummary
  ply: number | null
}

export interface Cause<K extends string = string> {
  key: K
  title: string
  /** What the label means, in terms the player can check. */
  meaning: string
  fix: string
  examples: Example[]
  early: boolean
}

export interface CompareRow {
  key: string
  label: string
  you: number
  opp: number
  unit: '' | '%' | 's'
  /** What the two numbers were counted over. */
  sample: string
  early: boolean
}

export interface Verdict {
  title: string
  detail: string
  cause: Cause | null
  /** False while there isn't enough evidence for a headline. */
  firm: boolean
}

export interface Report {
  games: number
  record: { win: number; loss: number; draw: number }
  from: number
  to: number
  verdict: Verdict
  what: Cause<What>[]
  how: Cause<How>[]
  /** Losses where the position was still playable at the end. */
  notLost: Example[]
  heldWinLosses: number
  compare: CompareRow[]
  speed: SpeedCheck | null
}

/** Whether playing fast actually goes with worse play, so the report doesn't overclaim. */
export interface SpeedCheck {
  fastMoves: number
  fastRate: number
  slowMoves: number
  slowRate: number
  /** Score (win = 1, draw = half) in the faster and slower half of games, by your average time per move. */
  halves: { games: number; fast: number; slow: number } | null
}

const WHAT: Record<Exclude<What, 'none'>, { title: string; verdict: string; meaning: string; fix: string }> = {
  hung: {
    title: 'Hung piece',
    verdict: 'You lose because you hang pieces',
    meaning: 'The deciding move let a piece be taken for nothing, or for too little.',
    fix: 'Before you let go of a piece, name every capture your opponent will have next.',
  },
  tactic: {
    title: 'Missed tactic',
    verdict: 'You lose because you miss tactics',
    meaning: 'A short combination decided the game: one you allowed, or one you had and didn\'t see.',
    fix: 'On every move, look at checks, captures and threats for both sides, in that order.',
  },
  opening: {
    title: 'Bad opening',
    verdict: 'You lose because of your openings',
    meaning: 'The deciding move came in the first 10 moves and wasn\'t simply a hung piece.',
    fix: 'Replay these openings and learn the one move that would have kept you level.',
  },
  endgame: {
    title: 'Weak endgame',
    verdict: 'You lose because of your endgames',
    meaning: 'The game was still open with six or fewer pieces left, not counting pawns and kings, and slipped there.',
    fix: 'Bring your king into play early and count pawn races before you trade.',
  },
  outplayed: {
    title: 'Slowly outplayed',
    verdict: 'You lose because your position slowly gets worse',
    meaning: 'No piece was lost to a single shot. The position got worse until it couldn\'t be held.',
    fix: 'When nothing is happening, find your worst-placed piece and improve it.',
  },
}

const HOW: Record<Exclude<How, 'none'>, { title: string; verdict: string; meaning: string; fix: string }> = {
  rushed: {
    title: 'Rushed',
    verdict: 'Your costliest blunders are quick ones',
    meaning: 'The deciding blunder was played in 5 seconds or less, with over half the clock left.',
    fix: 'Once the opening is over, take 10 seconds whenever a piece can be captured on either side.',
  },
  time: {
    title: 'Time trouble',
    verdict: 'You lose because you run out of time',
    meaning: 'You lost on time, or the deciding move came with under a tenth of your clock left.',
    fix: 'Aim to reach move 20 with half your clock left.',
  },
  thrown: {
    title: 'Thrown win',
    verdict: 'You lose games you were winning',
    meaning: 'You were ahead by +2 or better and still lost, without rushing or being short of time.',
    fix: 'When you\'re ahead, trade pieces and ask what your opponent wants before you attack.',
  },
}

const early = (n: number) => n < EARLY_SIGN
const of = (n: number, total: number) => `${n} of ${total}`

function group<K extends string>(
  losses: GameSummary[], pick: (g: GameSummary) => string, copy: Record<K, { title: string; meaning: string; fix: string }>,
): Cause<K>[] {
  return (Object.keys(copy) as K[])
    .map((key) => {
      const examples = losses.filter((g) => pick(g) === key).map((game) => ({ game, ply: game.loss!.ply }))
      const { title, meaning, fix } = copy[key]
      return { key, title, meaning, fix, examples, early: early(examples.length) }
    })
    .filter((c) => c.examples.length)
    .sort((a, b) => b.examples.length - a.examples.length)
}

function pickVerdict(what: Cause<What>[], how: Cause<How>[], losses: number): Verdict {
  // The most common label wins, whichever list it comes from. "Outplayed" says little, so it only wins alone.
  const all = [...how, ...what].sort((a, b) => b.examples.length - a.examples.length)
  const firm = all.filter((c) => !c.early)
  const best = firm.find((c) => c.key !== 'outplayed') ?? firm[0]
  if (!best) {
    const top = all[0]
    return {
      title: 'No clear verdict yet',
      detail: top
        ? `Early sign: "${top.title.toLowerCase()}" decided ${of(top.examples.length, losses)} losses. A verdict needs at least ${EARLY_SIGN} games behind it.`
        : `A verdict needs at least ${EARLY_SIGN} losses with the same cause.`,
      cause: top ?? null,
      firm: false,
    }
  }
  const copy = (HOW as Record<string, { verdict: string }>)[best.key] ?? (WHAT as Record<string, { verdict: string }>)[best.key]
  return { title: copy.verdict, detail: `${of(best.examples.length, losses)} losses. ${best.meaning}`, cause: best, firm: true }
}

const sum = (games: GameSummary[], side: 'you_' | 'opp_', key: keyof SideStats) =>
  games.reduce((t, g) => t + Number(g[side][key]), 0)

function compare(games: GameSummary[]): CompareRow[] {
  const rows: CompareRow[] = []
  const n = games.length
  const timed = games.filter((g) => g.base > 0 && g.you_.times.length && g.opp_.times.length)
  const add = (key: string, label: string, you: number, opp: number, unit: CompareRow['unit'], count: number, what = 'games') =>
    rows.push({ key, label, you, opp, unit, sample: `${count.toLocaleString('en')} ${what}`, early: early(count) })

  if (timed.length) {
    const you = timed.flatMap((g) => g.you_.times)
    const opp = timed.flatMap((g) => g.opp_.times)
    add('avg-time', 'Average time per move', mean(you), mean(opp), 's', timed.length)
    add('median-time', 'Typical (median) time per move', median(you), median(opp), 's', timed.length)
  }
  if (!n) return rows
  const per = (key: keyof SideStats) => [sum(games, 'you_', key) / n, sum(games, 'opp_', key) / n] as const
  add('blunders', 'Blunders per game', ...per('blunders'), '', n)
  if (timed.length) {
    const t = timed.length
    add('rushed', 'Rushed blunders per game', sum(timed, 'you_', 'rushedBlunders') / t, sum(timed, 'opp_', 'rushedBlunders') / t, '', t)
  }
  add('hung', 'Pieces hung per game', ...per('hung'), '', n)
  add('tactics', 'Tactics missed or allowed per game', ...per('tactics'), '', n)
  add('opening', 'Win chance lost per opening', ...per('openingLoss'), '%', n)
  const ends = games.filter((g) => g.you_.endgameMoves && g.opp_.endgameMoves)
  if (ends.length) {
    add('endgame', 'Win chance lost per 10 endgame moves',
      (10 * sum(ends, 'you_', 'endgameLoss')) / sum(ends, 'you_', 'endgameMoves'),
      (10 * sum(ends, 'opp_', 'endgameLoss')) / sum(ends, 'opp_', 'endgameMoves'), '%', ends.length)
  }
  const yours = games.filter((g) => g.you_.heldWin)
  const theirs = games.filter((g) => g.opp_.heldWin)
  if (yours.length && theirs.length) {
    const count = Math.min(yours.length, theirs.length)
    rows.push({
      key: 'conversion', label: 'Winning positions not won', unit: '%',
      you: (100 * yours.filter((g) => g.result !== 'win').length) / yours.length,
      opp: (100 * theirs.filter((g) => g.result !== 'loss').length) / theirs.length,
      sample: `${yours.length} yours, ${theirs.length} theirs`, early: early(count),
    })
  }
  return rows
}

function halves(games: GameSummary[]): SpeedCheck['halves'] {
  const timed = games.filter((g) => g.you_.times.length).sort((a, b) => mean(a.you_.times) - mean(b.you_.times))
  const half = Math.floor(timed.length / 2)
  if (half < EARLY_SIGN) return null
  const score = (gs: GameSummary[]) => 100 * mean(gs.map((g) => (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0)))
  return { games: half, fast: score(timed.slice(0, half)), slow: score(timed.slice(-half)) }
}

export function buildReport(all: GameSummary[]): Report {
  const games = [...all].sort((a, b) => b.endTime - a.endTime)
  const losses = games.filter((g) => g.loss)
  const what = group(losses, (g) => g.loss!.what, WHAT)
  const how = group(losses, (g) => g.loss!.how, HOW)
  const fastMoves = sum(games, 'you_', 'fastMoves')
  const slowMoves = sum(games, 'you_', 'slowMoves')
  return {
    games: games.length,
    record: {
      win: games.filter((g) => g.result === 'win').length,
      loss: losses.length,
      draw: games.filter((g) => g.result === 'draw').length,
    },
    from: games.at(-1)?.endTime ?? 0,
    to: games[0]?.endTime ?? 0,
    verdict: pickVerdict(what, how, losses.length),
    what,
    how,
    notLost: losses.filter((g) => g.loss!.what === 'none').map((game) => ({ game, ply: null })),
    heldWinLosses: losses.filter((g) => g.loss!.heldWin).length,
    compare: compare(games),
    speed: fastMoves && slowMoves
      ? {
          fastMoves, slowMoves,
          fastRate: (100 * sum(games, 'you_', 'fastBlunders')) / fastMoves,
          slowRate: (100 * sum(games, 'you_', 'slowBlunders')) / slowMoves,
          halves: halves(games),
        }
      : null,
  }
}
