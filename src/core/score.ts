/**
 * Scores are single integers in centipawns from White's point of view.
 * Forced mates are stored as +/-(MATE - movesToMate) so they sort above any normal score.
 */
export const MATE = 100_000
const MATE_FLOOR = 90_000

export const isMate = (s: number) => Math.abs(s) > MATE_FLOOR
export const mateIn = (s: number) => MATE - Math.abs(s)

export function fromUci(kind: 'cp' | 'mate', value: number, whiteToMove: boolean): number {
  const own = kind === 'cp' ? value : value > 0 ? MATE - value : -(MATE + value)
  return whiteToMove ? own : -own
}

/** Win chance (0-100) for White, using the logistic curve Lichess fitted to real games. */
export function winChance(score: number): number {
  if (isMate(score)) return score > 0 ? 100 : 0
  return 100 / (1 + Math.exp(-0.00368208 * score))
}

export function formatScore(score: number): string {
  if (isMate(score)) return `${score > 0 ? '' : '-'}M${mateIn(score)}`
  const pawns = score / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`
}

/** Move accuracy from win chance lost: 100 for no loss, falling towards 0. */
export function moveAccuracy(drop: number): number {
  return Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * Math.max(0, drop)) - 3.1669))
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

export function median(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
