import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { exchange, explainMistake, materialSwing } from '../src/core/tactics.ts'
import { fromUci, winChance, formatScore, MATE, median } from '../src/core/score.ts'
import { explainLoss, interpret, parseGame } from '../src/core/analyze.ts'
import { isUsable, openingName, parseTimeControl, toMeta } from '../src/core/games.ts'
import { fixOpening } from '../src/core/openings.ts'
import { parseInfo } from '../src/core/uci.ts'
import type { GameMeta, Mistake, RawGame } from '../src/core/types.ts'

const raw = (over: Partial<RawGame> = {}): RawGame => ({
  url: 'https://www.chess.com/game/live/1', uuid: 'g1', time_control: '600', time_class: 'rapid', end_time: 1, rated: true, rules: 'chess',
  eco: 'https://www.chess.com/openings/Italian-Game-Two-Knights-Defense-4.Ng5-d5',
  pgn: '[Event "x"]\n\n1. e4 {[%clk 0:09:58]} 1... e5 {[%clk 0:09:55.5]} 2. Nf3 {[%clk 0:09:50]} 2... d6 {[%clk 0:09:54]} 0-1',
  white: { username: 'Ann', rating: 1200, result: 'resigned' }, black: { username: 'Bob', rating: 1210, result: 'win' }, ...over,
})

describe('scores', () => {
  it('converts engine output to White\'s view', () => {
    expect(fromUci('cp', 50, true)).toBe(50)
    expect(fromUci('cp', 50, false)).toBe(-50)
    expect(fromUci('mate', 3, false)).toBe(-(MATE - 3))
    expect(fromUci('mate', -2, true)).toBe(-(MATE - 2))
  })
  it('maps scores to win chances', () => {
    expect(winChance(0)).toBe(50)
    expect(winChance(200)).toBeCloseTo(67.6, 1)
    expect(winChance(MATE - 1)).toBe(100)
    expect(winChance(-(MATE - 4))).toBe(0)
  })
  it('formats scores', () => {
    expect(formatScore(135)).toBe('+1.4')
    expect(formatScore(-(MATE - 3))).toBe('-M3')
  })
  it('reads UCI info lines', () => {
    expect(parseInfo('info depth 12 seldepth 18 multipv 1 score cp -31 nodes 9 pv e7e5 g1f3', false)).toEqual({ score: 31, pv: ['e7e5', 'g1f3'], depth: 12 })
  })
  it('takes medians', () => expect(median([5, 1, 3, 2])).toBe(2.5))
})

describe('games', () => {
  it('reads metadata from the player\'s side', () => {
    const m = toMeta(raw(), 'ANN')
    expect(m).toMatchObject({ side: 'w', result: 'loss', ending: 'resigned', you: 1200, base: 600, inc: 0, opening: 'Italian Game: Two Knights Defense' })
    expect(toMeta(raw(), 'bob')).toMatchObject({ side: 'b', result: 'win', ending: 'resigned' })
  })
  it('skips variants, unrated and empty games', () => {
    expect(isUsable(raw())).toBe(true)
    expect(isUsable(raw({ rules: 'chess960' }))).toBe(false)
    expect(isUsable(raw({ rated: false }))).toBe(false)
    expect(isUsable(raw({ pgn: '[Event "x"]\n\n0-1' }))).toBe(false)
  })
  it('parses time controls and openings', () => {
    expect(parseTimeControl('180+2')).toEqual({ base: 180, inc: 2 })
    expect(parseTimeControl('1/259200')).toEqual({ base: 0, inc: 0 })
    expect(openingName('https://www.chess.com/openings/Indian-Game-2.Bf4-d6-3.Nc3')).toBe('Indian Game')
    expect(openingName('https://www.chess.com/openings/Caro-Kann-Defense-Advance-Short-Variation-with-4-Nf3...e6')).toBe('Caro-Kann Defense: Advance Short Variation')
    expect(openingName(undefined)).toBe('Unknown opening')
    expect(['Birds Opening', 'Kings Pawn Opening', 'Caro Kann Defense Exchange Variation', 'Reti Opening'].map(fixOpening)).toEqual(['Bird\'s Opening', 'King\'s Pawn Opening', 'Caro-Kann Defense: Exchange Variation', 'Réti Opening'])
    expect(fixOpening(fixOpening('Caro Kann Defense Exchange Variation'))).toBe('Caro-Kann Defense: Exchange Variation')
    for (const name of ['Queens Gambit Declined', 'Queen\'s Gambit: Declined', 'Queen\'s Gambit Declined']) expect(fixOpening(name)).toBe('Queen\'s Gambit Declined')
    expect(fixOpening('Queens Gambit Declined Exchange Variation')).toBe('Queen\'s Gambit Declined: Exchange Variation')
  })
  it('reads clocks from the PGN', () => {
    const g = parseGame(raw().pgn!)
    expect(g.clocks).toEqual([598, 595.5, 590, 594])
    expect(g.fens).toHaveLength(5)
  })
})

describe('tactics', () => {
  it('settles exchanges', () => {
    // Rook takes a pawn defended by a pawn: not worth it.
    expect(exchange(new Chess('4k3/8/3p4/4p3/8/8/8/4RK2 w - - 0 1'), 'e5')).toBe(0)
    expect(exchange(new Chess('4k3/8/8/4p3/8/8/8/4RK2 w - - 0 1'), 'e5')).toBe(1)
  })
  it('counts material over a line, including a pending recapture', () => {
    const fen = '4k3/8/3p4/4n3/8/8/8/4RK2 w - - 0 1'
    expect(materialSwing(fen, ['e1e5'])).toEqual({ gain: -2, prize: 'n' })
  })
  const explain = (fen: string, uci: string, bestLine: string[], reply: string[], scoreBefore: number, scoreAfter: number) =>
    explainMistake({ fen, uci, bestLine, reply, scoreBefore, scoreAfter })

  it('spots a hung queen', () => {
    // 1.e4 e5 2.Qh5 Nc6 3.Qxe5+?? drops the queen for a pawn.
    const c = new Chess(); for (const m of ['e4', 'e5', 'Qh5', 'Nc6']) c.move(m)
    const r = explain(c.fen(), 'h5e5', ['f1c4'], ['c6e5'], 20, -800)
    expect(r.kind).toBe('hung')
    expect(r.note).toBe('This puts your queen where Nxe5 takes it for free.')
  })
  it('does not call an even trade a hung piece', () => {
    // Queens come off: Qxd8+ Kxd8 is a trade.
    const r = explain('rnbqkbnr/ppp2ppp/8/4p3/8/8/PPP2PPP/RNBQKBNR w KQkq - 0 1', 'd1d8', ['g1f3'], ['e8d8'], 100, -20)
    expect(r.kind).toBe('positional')
  })
  it('names a fork the move allowed', () => {
    // Black king g8 and queen d8... White rook a1, king e1: ...Nc2+ forks them.
    const r = explain('4k3/8/8/8/1n6/8/7P/R3K3 w - - 0 1', 'h2h3', ['a1c1'], ['b4c2', 'e1d2', 'c2a1'], 200, -500)
    expect(r.kind).toBe('allowed-tactic')
    expect(r.note).toBe('This allows Nc2+, which forks the king and rook.')
  })
  it('spots an allowed mate and a missed mate', () => {
    const c = new Chess(); for (const m of ['f3', 'e5']) c.move(m)
    expect(explain(c.fen(), 'g2g4', ['e2e4'], ['d8h4'], -60, -(MATE - 1)).note).toBe('This allows checkmate next move.')
    c.move('g4')
    const missed = explain(c.fen(), 'a7a6', ['d8h4'], ['e2e4'], -(MATE - 1), 50)
    expect(missed).toEqual({ kind: 'missed-tactic', note: 'Qh4# was checkmate.' })
  })
})

describe('why a game was lost', () => {
  const meta = { ...toMeta(raw(), 'Ann') } as GameMeta
  const moves = (n: number) => Array.from({ length: n }, (_, i) => ({ color: i % 2 ? 'b' : 'w' }))
  const err = (over: Partial<Mistake>): Mistake => ({
    ply: 5, side: 'w', san: '', uci: '', bestSan: '', bestUci: '', before: 60, after: 20, kind: 'hung', phase: 'middlegame', spent: 2, clock: 500, fen: '', punish: [], better: [], note: '', ...over,
  })
  const clocks = (n: number, left: number) => Array.from({ length: n }, () => left)

  it('picks the last fall from an even game, not an earlier one that was forgiven', () => {
    //              ply:  0   1   2   3   4   5   6   7   8
    const chances = [50, 10, 55, 55, 55, 20, 20, 18, 15]
    const v = explainLoss(meta, chances, [err({ ply: 1 }), err({})], false, moves(8), clocks(8, 500))
    expect(v).toEqual({ what: 'hung', how: 'rushed', ply: 5, heldWin: false })
  })
  it('separates rushed, time trouble and thrown wins', () => {
    const chances = [50, 50, 70, 70, 70, 20, 20, 18, 15]
    const at = (e: Partial<Mistake>, left: number) => explainLoss(meta, chances, [err(e)], true, moves(8), clocks(8, left)).how
    expect(at({ spent: 2, clock: 500 }, 500)).toBe('rushed')
    expect(at({ spent: 2, clock: 250 }, 250)).toBe('thrown')
    expect(at({ spent: 2, clock: 40 }, 40)).toBe('time')
    expect(at({ spent: 12, clock: 500 }, 500)).toBe('thrown')
  })
  it('labels by phase when no piece was simply hung', () => {
    const chances = [50, 50, 50, 50, 50, 20, 20, 18, 15]
    const what = (e: Partial<Mistake>) => explainLoss(meta, chances, [err(e)], false, moves(8), clocks(8, 500)).what
    expect(what({ kind: 'allowed-tactic', phase: 'opening' })).toBe('opening')
    expect(what({ kind: 'missed-tactic', phase: 'endgame' })).toBe('endgame')
    expect(what({ kind: 'missed-tactic' })).toBe('tactic')
    expect(what({ kind: 'positional' })).toBe('outplayed')
  })
  it('calls a slow slide outplayed', () => {
    const chances = [50, 46, 46, 40, 40, 33, 33, 25, 25]
    expect(explainLoss(meta, chances, [], false, moves(8), clocks(8, 500)).what).toBe('outplayed')
  })
  it('does not invent a reason when the position was still fine', () => {
    const v = explainLoss({ ...meta, ending: 'timeout' }, [50, 50, 50, 48], [], false, moves(3), clocks(3, 1))
    expect(v).toEqual({ what: 'none', how: 'time', ply: null, heldWin: false })
  })
})

it('interprets a whole game for both sides', () => {
  const g = raw()
  const game = parseGame(g.pgn!)
  const evals = [20, 25, 30, 30, 35].map((score) => ({ score, pv: [], depth: 1 }))
  const { summary, detail } = interpret(toMeta(g, 'Ann'), game, evals)
  expect(summary.you_).toMatchObject({ moves: 2, blunders: 0, times: [2, 8] })
  expect(summary.opp_.times).toEqual([4.5, 1.5])
  expect(detail.sans).toEqual(['e4', 'e5', 'Nf3', 'd6'])
})
