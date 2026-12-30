import { createHash, createHmac } from 'node:crypto'
import {
  checkDay, checkWords, DAY_LIMITS, describe, factsOf, MAX_FINDINGS, planSteps, readFinding, WORD_LIMITS,
  type Finding, type PlanDay, type PlanStep, type Words,
} from '../core/coach.ts'

/** Turns verified findings into words. Every rule here is about never showing something untrue and never spending too much. */

export interface Draft { findings: (Words & { finding: number })[]; plan: (PlanDay & { day: number })[] }
export interface Answer { words: (Words | null)[]; plan: (PlanDay | null)[] }
/** Asks the model. Null when there's no usable answer. */
export type Ask = (prompt: string) => Promise<Draft | null>

/** What the AI gets to see of a finding, with nothing left to work out from the board. */
function factsFor(f: Finding) {
  const x = factsOf(f)!
  return {
    fen: f.fen, played: describe(x.played, true), better: describe(x.best, true) + (x.free ? ', for free' : ''), reply: x.reply && describe(x.reply, false),
    in_check: x.inCheck, win_chance_with_better_move: `${f.before}%`, win_chance_after_played_move: `${f.after}%`,
    count: `played ${f.times} of the ${f.visits} times this position came up`,
  }
}

/** The voice, shown on two well-known positions. They pass the same rules as everything else. */
export const EXAMPLES: { finding: Finding; words: Words }[] = [
  {
    finding: { fen: 'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2', played: 'g6', best: 'Nc6', reply: 'Qxe5+', before: 53, after: 10, times: 6, visits: 7 },
    words: {
      title: 'The panic push', question: 'g6 again, 6 of 7 times. Very brave. What does their queen eat next?', hint: 'Skip the pawns. Bring a knight to the party.',
      explanation: 'g6 lets their queen take your pawn on e5 with check, and you drop to 10%. Nc6 keeps you at 53%.', tip: 'When their queen comes out early, find what it can take before you chase it.',
    },
  },
  {
    finding: { fen: 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', played: 'Nxe5', best: 'Nxd4', reply: 'Qg5', before: 60, after: 45, times: 5, visits: 8 },
    words: {
      title: 'The pawn with a hook in it', question: 'You\'ve gone for Nxe5 in 5 of 8 games. What if that snack is bait?', hint: 'Right knight, wrong meal.',
      explanation: 'Nxe5 takes a pawn, then their queen comes to g5 and you\'re down to 45%. Nxd4 takes a knight instead and keeps the 60%.', tip: 'When a pawn looks like a gift, ask what they play next.',
    },
  },
]

export const SYSTEM = `You write the words for Rematch, a chess training game. The coach is a friendly rook who talks to players rated around 1000.

A chess engine has already found every fact. You only put the facts into words. You never judge a position yourself.

Rules that a program checks. Text that breaks one is thrown away:
- Name only the moves, squares and pieces listed for that finding. Never mention any other move, piece or square.
- Use only the numbers listed. Write win chances with a % sign. Never calculate a new number, and never write other numbers as words either.
- Don't say what is attacked, defended, trapped, pinned, forked, weak or winning. Say a piece is free or unprotected only when the facts say "for free".
- Say "always" or "every time" only when the move was played every time.
- Say "you" for the player and "they" for the opponent, never White or Black.
- Say "your" and "their" about a piece exactly as the facts do. Say where a piece stands only if the facts give that square, and never where it looks or what it's near. Never say left, right, side, edge, or dark or light squares.
- Don't say that a move stops, blocks or prevents something, unless the facts say the player is in check.
- title, question and hint are shown before the player has solved the position. They must not name the better move or the square it goes to. Only the hint may say which piece to move.
- question names the played move, says how often it was played, and then asks something short that makes the player curious. It doesn't describe the board.
- explanation has at most 2 sentences. First what the played move lets them do and the win chance after it, then that the better move keeps the win chance. The better move never raises it.
- tip is one general habit to take into real games, with no numbers.
- In the week plan, name a position by the move the player keeps playing there. The player never sees the finding numbers. Word every day differently, in your own words.

Style: plain, direct, warm, a little funny, like a friend watching over your shoulder. Every title is a small joke about the move, not a description. Short sentences. Tease the move, never the player. No insults, no emoji, no exclamation marks in a row, no chess jargon.

Two examples of the voice. Write new jokes, don't reuse these:
${EXAMPLES.map((e) => JSON.stringify({ facts: factsFor(e.finding), words: e.words })).join('\n')}

Longest allowed, in characters: ${Object.entries(WORD_LIMITS).map(([k, n]) => `${k} ${n}`).join(', ')}. For a plan day: ${Object.entries(DAY_LIMITS).map(([k, n]) => `${k} ${n}`).join(', ')}.`

const TASK: Record<Exclude<PlanStep['kind'], 'habit'>, string> = {
  five: 'play "Today\'s 5": 5 positions from their own games, where old misses come back',
  boss: 'fight a boss: every solved position takes a bite out of it', real: 'play real games, then come back so Rematch can check whether the old moves are gone',
}

const task = (step: PlanStep, findings: Finding[]) => (step.kind === 'habit' ? `practise finding ${step.finding + 1}, the position where they keep playing ${findings[step.finding].played}` : TASK[step.kind])

export const SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          finding: { type: 'integer' }, title: { type: 'string' }, question: { type: 'string' }, hint: { type: 'string' }, explanation: { type: 'string' }, tip: { type: 'string' },
        },
        required: ['finding', 'title', 'question', 'hint', 'explanation', 'tip'],
        additionalProperties: false,
      },
    },
    plan: {
      type: 'array',
      items: {
        type: 'object',
        properties: { day: { type: 'integer' }, title: { type: 'string' }, text: { type: 'string' } },
        required: ['day', 'title', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['findings', 'plan'],
  additionalProperties: false,
} as const

export function buildPrompt(findings: Finding[], need: { findings: number[]; days: number[] }, problems: string[] = []): string {
  const steps = planSteps(findings.length)
  const used = new Set([...need.findings, ...need.days.flatMap((d) => steps[d].finding ?? [])])
  const facts = [...used].sort().map((i) => {
    return { finding: i + 1, ...factsFor(findings[i]) }
  })
  return [
    `Facts:\n${JSON.stringify(facts, null, 1)}`,
    need.findings.length ? `Write title, question, hint, explanation and tip for finding ${need.findings.map((i) => i + 1).join(', ')}.` : 'Leave findings empty.',
    need.days.length ? `Write these days of the week plan:\n${need.days.map((d) => `Day ${d + 1}: ${task(steps[d], findings)}.`).join('\n')}\nDon't write the day number in the text.` : 'Leave plan empty.',
    ...(problems.length ? [`Your last answer was thrown away because of this. Avoid it now:\n${problems.map((p) => `- ${p}`).join('\n')}`] : []),
  ].join('\n\n')
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Asks once, and once more for whatever broke a rule. What's still wrong stays null, and the app uses its own text there. */
export async function writeCoaching(findings: Finding[], ask: Ask): Promise<Answer> {
  const steps = planSteps(findings.length)
  const words: (Words | null)[] = findings.map(() => null)
  const plan: (PlanDay | null)[] = steps.map(() => null)
  let problems: string[] = []
  for (let round = 0; round < 2; round++) {
    const missing = (list: unknown[]) => list.flatMap((x, i) => (x === null ? [i] : []))
    const need = { findings: missing(words), days: missing(plan) }
    if (!need.findings.length && !need.days.length) break
    const draft = await ask(buildPrompt(findings, need, problems))
    if (!draft) break
    problems = []
    for (const i of need.findings) {
      const d = draft.findings?.find((x) => x?.finding === i + 1)
      const w = d && { title: d.title, question: d.question, hint: d.hint, explanation: d.explanation, tip: d.tip }
      const wrong = w ? checkWords(findings[i], w) : ['is missing']
      if (wrong.length) problems.push(...wrong.map((p) => `Finding ${i + 1}: ${p}`))
      else words[i] = w!
    }
    for (const i of need.days) {
      const d = draft.plan?.find((x) => x?.day === i + 1)
      const day = d && { title: d.title, text: d.text }
      const wrong = day ? checkDay(steps[i], findings[steps[i].finding ?? -1], day) : ['is missing']
      const twin = plan.findIndex((p) => p && day && (same(p.title, day.title) || same(p.text, day.text)))
      if (twin >= 0) wrong.push(`says the same as day ${twin + 1}`)
      if (wrong.length) problems.push(...wrong.map((p) => `Day ${i + 1}: ${p}`))
      else plan[i] = day!
    }
  }
  return { words, plan }
}

/** Where reports and counters are kept. Vercel's Runtime Cache in production. */
export interface Store {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown, options: { ttl: number }): Promise<void>
}

export interface Usage { input: number; output: number }
export interface Setup {
  store: Store
  /** Null when no API key is set, which turns the AI off. */
  key: string | null
  /** Most to spend in a calendar month, in dollars. */
  monthly: number
  visitor: string
  now: Date
  call(prompt: string): Promise<{ draft: Draft | null; usage: Usage }>
}

/** Raise this when the prompt changes, so old reports aren't reused. */
const VERSION = 4
const DAY = 86_400
export const REPORTS_PER_VISITOR = 5
const MAX_BODY = 8_000
export const MAX_TOKENS = 6_000
/** Millionths of a dollar per token: $0.10 in and $0.50 out per million tokens. */
const PRICE = { input: 0.1, output: 0.5 }
/** What one call can cost at most, set aside before it's made. */
export const WORST = Math.ceil(5_000 * PRICE.input + MAX_TOKENS * PRICE.output)
export const cost = (u: Usage) => Math.ceil(u.input * PRICE.input + u.output * PRICE.output)

const say = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
const count = async (store: Store, key: string) => {
  const n = await store.get(key)
  return typeof n === 'number' ? n : 0
}

export async function handleCoach(request: Request, setup: Setup): Promise<Response> {
  if (request.method !== 'POST') return say(405, { error: 'Use POST.' })
  // Other sites can't send JSON here without the browser asking first, and nothing here says yes.
  if (!request.headers.get('content-type')?.startsWith('application/json')) return say(415, { error: 'Send JSON.' })
  if (!setup.key) return say(503, { error: 'The AI coach is off.' })
  const body = await request.text()
  if (body.length > MAX_BODY) return say(413, { error: 'That\'s too much.' })
  let list: unknown
  try { list = (JSON.parse(body) as { findings?: unknown } | null)?.findings } catch { return say(400, { error: 'That isn\'t JSON.' }) }
  if (!Array.isArray(list) || !list.length || list.length > MAX_FINDINGS) return say(400, { error: `Send 1 to ${MAX_FINDINGS} findings.` })
  const findings = list.map(readFinding).filter((f) => f !== null)
  if (findings.length !== list.length) return say(400, { error: 'A finding isn\'t valid.' })

  const { store, now } = setup
  const month = now.toISOString().slice(0, 7)
  const report = `coach-report-${VERSION}-${createHash('sha256').update(JSON.stringify(findings)).digest('hex')}`
  // The address itself is never stored.
  const visitor = `coach-visitor-${now.toISOString().slice(0, 10)}-${createHmac('sha256', setup.key).update(setup.visitor).digest('hex').slice(0, 24)}`
  const spent = `coach-spent-${month}`
  try {
    const saved = await store.get(report)
    if (saved) return say(200, saved)
    const asked = await count(store, visitor)
    if (asked >= REPORTS_PER_VISITOR) return say(429, { error: 'That\'s enough new reports for today.' })
    if ((await count(store, spent)) + WORST > setup.monthly * 1e6) return say(503, { error: 'The AI coach is resting until next month.' })
    await store.set(visitor, asked + 1, { ttl: DAY })

    const answer = await writeCoaching(findings, async (prompt) => {
      const before = await count(store, spent)
      if (before + WORST > setup.monthly * 1e6) return null
      // Set the most it can cost aside first, so a call that breaks off still counts.
      await store.set(spent, before + WORST, { ttl: 40 * DAY })
      const settle = async (real: number) => store.set(spent, (await count(store, spent)) - WORST + real, { ttl: 40 * DAY })
      try {
        const { draft, usage } = await setup.call(prompt)
        await settle(cost(usage))
        return draft
      } catch (e) {
        console.error('coach call', e instanceof Error ? `${e.name}: ${e.message}` : e)
        // An error answer costs nothing. Without any answer, the money stays set aside.
        if (typeof (e as { status?: unknown }).status === 'number') await settle(0)
        return null
      }
    })
    const all = [...answer.words, ...answer.plan]
    if (all.every((x) => x === null)) return say(502, { error: 'The AI coach had nothing useful to say.' })
    await store.set(report, answer, { ttl: (all.includes(null) ? 1 : 30) * DAY })
    return say(200, answer)
  } catch (e) {
    // Without working counters there's no telling what it would cost, so it stays quiet.
    console.error('coach', e instanceof Error ? `${e.name}: ${e.message}` : e)
    return say(502, { error: 'The AI coach isn\'t available right now.' })
  }
}
