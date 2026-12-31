import type { Step } from '../core/lesson.ts'
import type { GameSummary, Mistake, TimeClass } from '../core/types.ts'

export const TIME_CLASSES: { key: TimeClass; label: string }[] = [
  { key: 'rapid', label: 'Rapid' },
  { key: 'blitz', label: 'Blitz' },
  { key: 'bullet', label: 'Bullet' },
  { key: 'daily', label: 'Daily' },
]

export const COLOR = { w: 'White', b: 'Black' }

const short = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' })
const full = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' })
const date = (s: number) => new Date(s * 1000)
export const shortDate = (s: number) => (date(s).getFullYear() === new Date().getFullYear() ? short : full).format(date(s))
export const dateRange = (from: number, to: number) =>
  shortDate(from) === shortDate(to) ? full.format(date(to)) : full.formatRange(date(from), date(to))

/** `12.` for White's move, `12…` for Black's. */
export const moveNumber = (ply: number) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'}`
/** `e4 c6 d4` -> `1. e4 c6 2. d4`. */
export const numbered = (line: string[]) => line.map((san, i) => (i % 2 ? san : `${i / 2 + 1}.\u00a0${san}`)).join(' ')
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`
/** The sample player's opponents have no names. */
export const opponentName = (g: GameSummary) => (g.opponent.name ? `${g.opponent.name} (${g.opponent.rating})` : `an opponent rated ${g.opponent.rating}`)
export const seconds = (s: number) => (s < 60 ? `${s < 10 ? Math.round(s * 10) / 10 : Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`)
export const clockTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export const severity = (m: Mistake) => {
  const drop = m.before - m.after
  return drop >= 19.95 ? 'blunder' : drop >= 9.95 ? 'mistake' : 'slip'
}

export const percent = (n: number) => `${Math.round(n)}%`

/** `2 fixes, 1 to settle and 2 new moves`. */
export function contents(steps: Step[]): string {
  const n = (k: Step['kind']) => steps.filter((s) => s.kind === k).length
  const parts = [n('fix') && plural(n('fix'), 'fix', 'fixes'), n('settle') && `${n('settle')} to settle`, n('new') && plural(n('new'), 'new move')].filter(Boolean) as string[]
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
}
