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
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`
/** The sample player's opponents have no names. */
export const opponentName = (g: GameSummary) => (g.opponent.name ? `${g.opponent.name} (${g.opponent.rating})` : `an opponent rated ${g.opponent.rating}`)
export const seconds = (s: number) => (s < 60 ? `${s < 10 ? Math.round(s * 10) / 10 : Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`)
export const clockTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export const severity = (m: Mistake) => {
  const drop = m.before - m.after
  return drop >= 19.95 ? 'blunder' : drop >= 9.95 ? 'mistake' : 'slip'
}

/** "tomorrow", "in 3 days". */
export function dayAway(d: Date): string {
  const days = Math.max(0, Math.round((d.getTime() - new Date().setHours(0, 0, 0, 0)) / 86_400_000))
  return days < 1 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
}
export const percent = (n: number) => `${Math.round(n)}%`
