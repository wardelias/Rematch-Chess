import { describe, expect, it } from 'vitest'
import { buildBosses, BOSS_MAX, type Roster } from '../src/core/bosses.ts'
import type { Progress } from '../src/core/review.ts'
import type { GameSummary, What } from '../src/core/types.ts'
import { mistake, waiting } from './make.ts'

const lost = (what: What, count: number) => Array.from({ length: count }, (_, i) => ({
  id: `${what}${i}`, side: 'w', result: 'loss', endTime: i, loss: { what, how: 'none', ply: 21, heldWin: false }, errors: [mistake({ fen: `${what}${i} w - - 0 11` })],
} as unknown as GameSummary))
const key = (what: What, i: number) => `${what}${i} w - -`
const solve = (what: What, count: number) => new Map<string, Progress>(Array.from({ length: count }, (_, i) => [key(what, i), waiting(0, { solved: true })]))

describe('bosses', () => {
  const games = [...lost('tactic', 14), ...lost('hung', 7), ...lost('endgame', 4)]
  it('come from the most common losses, with 5 to 10 positions each', () => {
    expect(buildBosses(games, new Map(), []).map((b) => [b.key, b.left, b.state])).toEqual([['tactic', BOSS_MAX, 'open'], ['hung', 7, 'locked']])
  })
  it('lose health for every solved position, and unlock the next when beaten', () => {
    const roster: Roster = [['tactic', Array.from({ length: 10 }, (_, i) => key('tactic', i))]]
    expect(buildBosses(games, solve('tactic', 4), roster)[0]).toMatchObject({ left: 6, state: 'open' })
    expect(buildBosses(games, solve('tactic', 10), roster).map((b) => b.state)).toEqual(['beaten', 'open'])
  })
  it('keep their positions while a fight is on', () => {
    const roster: Roster = [['hung', Array.from({ length: 5 }, (_, i) => key('hung', i))]]
    const [first] = buildBosses([...games, ...lost('hung', 30)], new Map(), roster)
    expect(first.key).toBe('hung')
    expect(first.positions).toHaveLength(5)
  })
})
