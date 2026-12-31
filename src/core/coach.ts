import { Chess, type Move } from 'chess.js'
import type { Habit } from './habits.ts'
import { dayKey } from './levels.ts'
import { freePiece } from './tactics.ts'
import { PIECE_NAME } from './words.ts'

/**
 * The AI coach only words what Stockfish and this code found. This file holds what it gets to see,
 * the rules its answer has to pass, and the text that's used without it.
 */

/** Everything the AI is told about one repeated mistake. No names, no games. */
export interface Finding {
  fen: string
  played: string
  best: string
  /** The strongest answer to the played move. */
  reply: string | null
  /** Win chance in percent with the best move, and after the played one. */
  before: number
  after: number
  /** Times the move was played, of the times the position was reached. */
  times: number
  visits: number
}

export interface Words { title: string; question: string; hint: string; explanation: string; tip: string }
export interface PlanDay { title: string; text: string }

export const MAX_FINDINGS = 5
export const WORD_LIMITS: Record<keyof Words, number> = { title: 40, question: 90, hint: 90, explanation: 120, tip: 90 }
export const DAY_LIMITS: Record<keyof PlanDay, number> = { title: 32, text: 110 }

export const findingOf = (h: Habit): Finding => ({
  fen: h.mistake.fen, played: h.mistake.san, best: h.mistake.bestSan, reply: h.mistake.punish[0] ?? null,
  before: Math.round(h.mistake.before), after: Math.round(h.mistake.after), times: h.times, visits: h.visits,
})

/** What follows from a finding by the rules of chess alone. */
export interface Facts { finding: Finding; side: 'White' | 'Black'; inCheck: boolean; played: Move; best: Move; reply: Move | null; free: string | null }

/** Null when a move isn't legal, so nothing but real chess gets through. */
export function factsOf(f: Finding): Facts | null {
  try {
    const c = new Chess(f.fen)
    const side = c.turn() === 'w' ? 'White' : 'Black'
    const inCheck = c.inCheck()
    const best = c.move(f.best)
    c.undo()
    const played = c.move(f.played)
    const reply = f.reply === null ? null : c.move(f.reply)
    if (best.san === played.san) return null
    return { finding: f, side, inCheck, played, best, reply, free: freePiece(f.fen, best.from + best.to + (best.promotion ?? '')) }
  } catch {
    return null
  }
}

const whole = (n: unknown, min: number, max: number): n is number => Number.isInteger(n) && (n as number) >= min && (n as number) <= max

/** Checks a finding that came in from outside, and drops everything that doesn't belong in one. */
export function readFinding(x: unknown): Finding | null {
  if (typeof x !== 'object' || x === null) return null
  const { fen, played, best, reply, before, after, times, visits } = x as Record<string, unknown>
  if (typeof fen !== 'string' || fen.length > 100 || typeof played !== 'string' || typeof best !== 'string' || !(reply === null || typeof reply === 'string')) return null
  if (!whole(before, 0, 100) || !whole(after, 0, 100) || !whole(visits, 1, 9999) || !whole(times, 1, visits)) return null
  const f = factsOf({ fen, played, best, reply, before, after, times, visits })
  // Written out again from the board, so no other text can ride along.
  return f && { fen: new Chess(fen).fen(), played: f.played.san, best: f.best.san, reply: f.reply?.san ?? null, before, after, times, visits }
}

const PIECES = 'pawn|knight|bishop|rook|queen|king'
const NUMBER: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  hundred: 100, thousand: 1000, twice: 2, thrice: 3, double: 2, triple: 3, half: 50,
}
const SAN = /\b(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8])(?:=[QRBN])?[+#]?/g
const INSULT = /\b(stupid|idiot\w*|dumb\w*|moron\w*|pathetic|terrible|awful|horrible|hopeless|embarrass\w*|loser|useless|lazy|ashamed|shameful|clueless|ridiculous|garbage|trash|worst)\b/i
/** Judgments about the position. Only the engine gets to make those. */
const CLAIM = /\b(fork\w*|pin|pins|pinned|pinning|skewer\w*|sacrific\w*|discovered|trap|traps|trapped|attack\w*|threat\w*|weak\w*|winning|losing position|zugzwang|stalemate|initiative|tempo|overload\w*|outpost)\b/i
const GUARD = /\b(undefended|unprotected|unguarded|hang(?:s|ing)?|protect\w*|defend\w*|guard\w*|bodyguard)\b/i

/** Where things stand in relation to each other. Only the engine and the board know that. */
const NEAR = /\b(close to|next to|near|beside|behind|in front of|eye[sd]|eyeing|aim(?:s|ed|ing)?|star(?:es|ing) at|look(?:s|ing) at|facing|lined up)\b/i
/** Left and right depend on who's looking, and square colors are easy to get wrong. */
const SIDE = /\b((?:far|on the|to the|on your|to your) (?:left|right)|(?:left|right)[- ]?(?:most|hand|side|edge|wing)|(?:king|queen)[- ]?side|edge|corner|flank|(?:dark|light)[- ]squared?)\b/i
/** What a move prevents is the engine's call. Only a check has to be stopped. */
const STOP = /\b(stop(?:s|ped|ping)?|prevent\w*|block(?:s|ed|ing)?|avoid\w*)\b/i
/** The better move holds on to the win chance. Nothing raises it. */
const RAISE = /\b(lift(?:s|ed|ing)?|rais(?:es?|ed|ing)|boost\w*|improv\w*|climb\w*|jump(?:s|ed|ing)?|gain\w*|more chances?|better chances?|higher)\b/i

const bare = (san: string) => san.replace(/[+#]/g, '')
const named = (text: string) => [...text.matchAll(new RegExp(`\\b(${PIECES})s?\\b`, 'gi'))].map((m) => m[1].toLowerCase())

/** The pieces the facts are about, by owner. */
function owners(f: Facts): Record<'your' | 'their', Set<string>> {
  const { played, best, reply } = f
  const set = (...p: (string | false | undefined)[]) => new Set(p.filter((x) => typeof x === 'string').map((x) => PIECE_NAME[x]))
  const check = (m: Move | null) => m !== null && /[+#]/.test(m.san)
  return {
    your: set(played.piece, best.piece, played.promotion, best.promotion, reply?.captured, (f.inCheck || check(reply)) && 'k'),
    their: set(reply?.piece, reply?.promotion, played.captured, best.captured, (check(played) || check(best)) && 'k'),
  }
}

/** Says whose a piece is, or where it stands, and gets it wrong. `before` is for text about the position nobody has moved in yet. */
function misplaced(text: string, about: Facts, before: boolean): string[] {
  const out: string[] = []
  const own = owners(about)
  const board = new Chess(about.finding.fen)
  const me = board.turn()
  const moves = [about.played, about.best, ...(about.reply ? [about.reply] : [])]
  for (const [all, who, piece] of text.matchAll(new RegExp(`\\b(your|their)\\s+(?:[a-z]+\\s+)?(${PIECES})s?\\b`, 'gi'))) {
    if (!own[who.toLowerCase() as 'your' | 'their'].has(piece.toLowerCase())) out.push(`says "${all}", but the facts name no such piece of ${/your/i.test(who) ? 'the player' : 'the opponent'}`)
  }
  for (const [all, who, piece, square] of text.matchAll(new RegExp(`(?:\\b(your|their)\\s+(?:[a-z]+\\s+)?)?\\b(${PIECES})\\s+(?:[a-z]+\\s+)?on\\s+([a-h][1-8])\\b`, 'gi'))) {
    const fits = (type: string, color: string) => PIECE_NAME[type] === piece.toLowerCase() && (!who || /your/i.test(who) === (color === me))
    const now = board.get(square as Move['to'])
    if (!(now && fits(now.type, now.color)) && !(!before && moves.some((m) => m.to === square && fits(m.piece, m.color)))) out.push(`says "${all}", but that piece isn't there`)
  }
  for (const [all, square] of text.matchAll(/\b(?:yours|theirs|on)\s+(?:on\s+)?([a-h][1-8])\b/gi)) {
    if (/yours|theirs/i.test(all) || (before && !board.get(square as Move['to']))) out.push(`says "${all}", but nothing stands there yet`)
  }
  return out
}

/** Everything in a text that the facts don't back up. `about` is null for text about no position in particular. */
function unproven(text: string, about: Facts | null, numbers: number[], general = false): string[] {
  const out: string[] = []
  const moves = about ? [about.played, about.best, ...(about.reply ? [about.reply] : [])] : []
  const f = about?.finding
  if (/[<>{}[\]\\]|https?:|www\./i.test(text)) out.push('uses symbols or links')
  if (INSULT.test(text)) out.push('sounds insulting')

  // Moves and squares.
  const squares = new Set(moves.flatMap((m) => [m.from, m.to] as string[]))
  const sans = new Set(moves.map((m) => bare(m.san)))
  for (const [move] of text.matchAll(SAN)) {
    const square = /^[a-h][1-8]$/.test(bare(move))
    if (!sans.has(bare(move)) && !(square && squares.has(bare(move)))) out.push(`names ${move}, which isn't in the facts`)
  }
  for (const [, square] of text.matchAll(/\b(?:play(?:s|ed|ing)?|push(?:es|ed|ing)?|try|after)\s+([a-h][1-8])\b/gi)) {
    if (!sans.has(square)) out.push(`calls ${square} a move`)
  }
  for (const [all, piece, square] of text.matchAll(new RegExp(`\\b(${PIECES})\\s+(?:\\w+\\s+)?to\\s+([a-h][1-8])`, 'gi'))) {
    if (!moves.some((m) => PIECE_NAME[m.piece] === piece.toLowerCase() && m.to === square)) out.push(`says "${all}"`)
  }
  if (/\bcastl/i.test(text) && !moves.some((m) => m.san.startsWith('O-O'))) out.push('mentions castling')

  // Pieces, and what gets taken.
  const involved = new Set(moves.flatMap((m) => [m.piece, m.captured, m.promotion]).filter((p) => p !== undefined).map((p) => PIECE_NAME[p]))
  if (about?.inCheck || moves.some((m) => /[+#]/.test(m.san))) involved.add('king')
  if (about) for (const p of new Set(named(text))) if (!involved.has(p)) out.push(`mentions a ${p} that isn't in the facts`)
  const the = '(?:(?:the|a|an|your|their|that|this|free|loose|whole|on|off)\\s+)*'
  for (const [all, taker, taken] of text.matchAll(new RegExp(`\\b(${PIECES})\\s+(?:takes?|captures?|grabs?|taking|x)\\s+${the}(${PIECES})`, 'gi'))) {
    if (!moves.some((m) => PIECE_NAME[m.piece] === taker.toLowerCase() && m.captured && PIECE_NAME[m.captured] === taken.toLowerCase())) out.push(`says "${all}"`)
  }
  for (const [all, taken] of about ? text.matchAll(new RegExp(`\\b(?:takes?|taking|captur\\w+|grab\\w*|wins?|snatch\\w*|eats?|pocket\\w*|collect\\w*)\\s+${the}(${PIECES})`, 'gi')) : []) {
    if (!moves.some((m) => m.captured && PIECE_NAME[m.captured] === taken.toLowerCase())) out.push(`says "${all}"`)
  }
  for (const [all, lost] of about ? text.matchAll(new RegExp(`\\b(?:los(?:e|es|ing|t)|drop(?:s|ped|ping)?|giv(?:e|es|ing) (?:away|up)|costs? you)\\s+${the}(${PIECES})`, 'gi')) : []) {
    if (!about?.reply?.captured || PIECE_NAME[about.reply.captured] !== lost.toLowerCase()) out.push(`says "${all}"`)
  }

  // Judgments.
  if (/\b(check)?mate[ds]?\b/i.test(text) && !moves.some((m) => m.san.endsWith('#'))) out.push('mentions checkmate')
  if (/\b(with|in|gives?|giving|the) check\b/i.test(text) && !about?.inCheck && !moves.some((m) => m.san.endsWith('+'))) out.push('mentions a check')
  if (!general) {
    const claim = CLAIM.exec(text)
    if (claim) out.push(`judges the position ("${claim[0]}")`)
    if (/\bfree\b/i.test(text) && !about?.free) out.push('calls something free')
    if (GUARD.test(text) && !about?.free) out.push('says what is or isn\'t protected')
    const near = NEAR.exec(text)
    if (near) out.push(`says where pieces stand or look ("${near[0]}")`)
    const side = SIDE.exec(text)
    if (side) out.push(`says "${side[0]}", which isn't in the facts`)
    const stop = about && !about.inCheck && STOP.exec(text)
    if (stop) out.push(`says what a move prevents ("${stop[0]}")`)
    const raise = RAISE.exec(text)
    if (raise) out.push(`says "${raise[0]}", but the better move only keeps the win chance`)
  }
  if (/\b(white|black)\b/i.test(text)) out.push('says White or Black instead of "you" and "they"')

  if (/\bfindings\b|\b(?:the|this|that|each|first|second|third|fourth|fifth|last)\s+finding\b|\b(?:first|second|third|fourth|fifth) position\b/i.test(text)) out.push('talks about findings or numbered positions, which the player never sees')

  // Numbers. Win chances are percentages, and only counts go without a sign.
  const rest = text.replace(SAN, ' ')
  for (const [all, digits, sign] of rest.matchAll(/(\d+(?:[.,]\d+)?)(\s*(?:%|percent\b|points?\b))?/gi)) {
    const n = Number(digits.replace(',', '.'))
    const fine = !sign ? numbers.includes(n) : /point/i.test(sign) ? false : f !== undefined && (n === f.before || n === f.after)
    if (!fine) out.push(`uses the number ${all.trim()}`)
  }
  for (const [word] of rest.matchAll(new RegExp(`\\b(${Object.keys(NUMBER).join('|')})\\b`, 'gi'))) if (!numbers.includes(NUMBER[word.toLowerCase()])) out.push(`uses the number "${word}"`)
  if (f && !general && f.times < f.visits && /\b(every (single )?time|each time|always|every game|all of)\b/i.test(text)) out.push('says always, but it was not every time')
  return out
}

function fits<K extends string>(text: Record<K, string>, limits: Record<K, number>): string[] {
  return (Object.keys(limits) as K[]).flatMap((k) => {
    const s: unknown = text?.[k]
    return typeof s !== 'string' || !s.trim() ? [`${k} is missing`] : s.length > limits[k] ? [`${k} is longer than ${limits[k]} characters`] : []
  })
}

const sentences = (s: string) => s.split(/[.!?]+(?:\s+|$)/).filter((x) => x.trim()).length

/** What's wrong with the words for a finding. Empty when they may be shown. */
export function checkWords(f: Finding, w: Words): string[] {
  const facts = factsOf(f)
  if (!facts) return ['the finding isn\'t legal chess']
  const out = fits(w, WORD_LIMITS)
  if (out.length) return out
  const counts = [f.times, f.visits]
  for (const k of ['title', 'question', 'hint', 'explanation', 'tip'] as const) out.push(...unproven(w[k], facts, counts, k === 'tip').map((p) => `${k} ${p}`))
  if (sentences(w.explanation) > 2) out.push('explanation has more than 2 sentences')
  if (!w.question.includes('?')) out.push('question doesn\'t ask anything')
  for (const k of ['title', 'question', 'hint', 'explanation'] as const) out.push(...misplaced(w[k], facts, k !== 'explanation').map((p) => `${k} ${p}`))
  // These show up before the position is solved.
  const { best, played } = facts
  const mover = PIECE_NAME[best.piece]
  for (const k of ['title', 'question', 'hint'] as const) {
    if (w[k].includes(bare(best.san)) || (best.to !== played.to && w[k].includes(best.to))) out.push(`${k} gives the answer away`)
    // Which piece to move is what the hint is for.
    else if (k !== 'hint' && best.piece !== played.piece && new RegExp(`(?<!\\btheir )\\b${mover}\\b`, 'i').test(w[k])) out.push(`${k} gives the answer away by naming the ${mover}`)
  }
  if (!w.question.includes(bare(played.san)) && !new RegExp(`\\b${f.times}\\b`).test(w.question)) out.push('question doesn\'t say which move keeps coming back')
  return out
}

export type PlanStep = { kind: 'habit'; finding: number } | { kind: 'five' | 'boss' | 'real'; finding?: undefined }

/** What to do on each day of the week. The code decides that, the AI only words it. */
export function planSteps(findings: number): PlanStep[] {
  const habit = (finding: number): PlanStep => (finding < findings ? { kind: 'habit', finding } : { kind: 'five' })
  return [habit(0), { kind: 'five' }, habit(1), { kind: 'boss' }, { kind: 'five' }, habit(2), { kind: 'real' }]
}

export function checkDay(step: PlanStep, f: Finding | undefined, day: PlanDay): string[] {
  const out = fits(day, DAY_LIMITS)
  if (out.length) return out
  const facts = step.kind === 'habit' && f ? factsOf(f) : null
  const numbers = step.kind === 'five' ? [5] : step.kind === 'habit' && f ? [f.times, f.visits] : []
  return (['title', 'text'] as const).flatMap((k) => unproven(day[k], facts, numbers).map((p) => `${k} ${p}`))
}

/** New words come at most once a day. After a no from the server, a few minutes are enough. */
const AGAIN = 24 * 60 * 60 * 1000
const RETRY = 10 * 60 * 1000

/** A try that brought no words never costs the player their day, so closing the page early is fine. */
export const mayAsk = (saved: { asked: number; failed?: number; coaching: Coaching | null } | undefined, now: number) =>
  !saved || (now - (saved.failed ?? 0) >= RETRY && (!saved.coaching || now - saved.asked >= AGAIN))

/** The words without the AI. */
export const templateWords = (h: Habit): Words => ({
  title: h.free ? `The free ${h.free}` : h.opening,
  question: `You've played ${h.mistake.san} here ${h.times} of ${h.visits} times. What's better?`,
  hint: 'Where does it do the most good?',
  explanation: h.mistake.note,
  tip: 'Now do it in a real game.',
})

export function templateDay(step: PlanStep, f?: Finding): PlanDay {
  switch (step.kind) {
    case 'habit': return { title: `Swap ${f!.played} for ${f!.best}`, text: 'Find the better move on the board until it feels normal.' }
    case 'five': return { title: 'Today\'s 5', text: 'Five positions from your own games. A missed one comes back until you solve it.' }
    case 'boss': return { title: 'Fight a boss', text: 'Every position you solve takes a bite out of it.' }
    case 'real': return { title: 'Play real games', text: 'Then come back. Rematch checks whether the old moves are gone.' }
  }
}

/** A move with nothing left to work out: whose piece, from where, and what it takes. */
export function describe(m: Move, mine: boolean): string {
  const [whose, other] = mine ? ['your', 'their'] : ['their', 'your']
  const end = m.san.endsWith('#') ? ', checkmate' : m.san.endsWith('+') ? ', with check' : ''
  if (m.san.startsWith('O-O')) return `${m.san}: ${mine ? 'you castle' : 'they castle'}${end}`
  const act = m.captured ? `takes ${other} ${PIECE_NAME[m.captured]} on ${m.isEnPassant() ? `${m.to[0]}${m.from[1]}` : m.to}` : `goes to ${m.to}`
  return `${m.san}: ${whose} ${PIECE_NAME[m.piece]} on ${m.from} ${act}${m.promotion ? ` and becomes a ${PIECE_NAME[m.promotion]}` : ''}${end}`
}

/** The words that were written for a player's habits, and the week plan that goes with them. */
export interface Coaching {
  words: Record<string, Words>
  /** Habits the plan was written for, in order. */
  of: string[]
  plan: (PlanDay | null)[]
}

/** Words written earlier only stay while they're still true: counts change as new games come in. */
export function wordsFor(h: Habit, coaching: Coaching | null): Words & { ai: boolean } {
  const w = coaching?.words[h.id]
  return w && !checkWords(findingOf(h), w).length ? { ...w, ai: true } : { ...templateWords(h), ai: false }
}

export function weekPlan(habits: (Habit | undefined)[], coaching: Coaching | null): (PlanDay & { step: PlanStep; ai: boolean })[] {
  return planSteps(habits.length).map((planned, i) => {
    const h = planned.kind === 'habit' ? habits[planned.finding] : undefined
    // A habit that has dropped out of the last 12 months leaves its day to today's 5.
    const step: PlanStep = planned.kind === 'habit' && !h ? { kind: 'five' } : planned
    const f = h && findingOf(h)
    const day = coaching?.plan[i]
    const same = !h || coaching?.of[step.finding!] === h.id
    return day && same && coaching?.of.length && !checkDay(step, f, day).length ? { ...day, step, ai: true } : { ...templateDay(step, f), step, ai: false }
  })
}

/** Which day of the week plan it is, from 0. Null when there's none running. */
export function planDay(from: string | undefined, now: Date): number | null {
  if (!from) return null
  const [y, m, d] = from.split('-').map(Number)
  const [ty, tm, td] = dayKey(now).split('-').map(Number)
  const day = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86_400_000)
  return day >= 0 && day < 7 ? day : null
}

/** What counts towards the tasks of a week. Days are written like `2026-12-30`. */
export interface PlanRecord {
  /** The date of each day of the plan. */
  dates: string[]
  solved(finding: number): boolean
  /** Days on which today's 5 was finished, and on which a boss was fought. */
  fives: string[]
  fights: string[]
  /** The day of the last real game. */
  lastGame: string | null
}

/** Which tasks of the week are done. Each set or fight ticks the next open task of its kind, so doing more than planned counts too. */
export function planDone(steps: PlanStep[], r: PlanRecord): boolean[] {
  const inWeek = (days: string[]) => new Set(days.filter((d) => d >= r.dates[0] && d <= r.dates[r.dates.length - 1])).size
  const left = { five: inWeek(r.fives), boss: inWeek(r.fights) }
  return steps.map((step, i) => {
    if (step.kind === 'habit') return r.solved(step.finding)
    if (step.kind === 'real') return r.lastGame !== null && r.lastGame >= r.dates[i]
    return left[step.kind]-- > 0
  })
}
