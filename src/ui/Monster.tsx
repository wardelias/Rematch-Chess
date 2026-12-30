import type { BossKey } from '../core/bosses.ts'

export const BOSS: Record<BossKey, { name: string; about: string }> = {
  tactic: { name: 'The Ambusher', about: 'Tactics you missed or allowed' },
  hung: { name: 'The Pickpocket', about: 'Pieces you left hanging' },
  endgame: { name: 'The Grinder', about: 'Endgames that slipped away' },
  opening: { name: 'The Gatekeeper', about: 'Games lost in the first 10 moves' },
  outplayed: { name: 'The Squeezer', about: 'Positions that slowly got worse' },
}

const COLOR: Record<BossKey, string> = { tactic: '#6fb7ff', hung: '#ffd166', endgame: '#5fd0a5', opening: '#ff9f7a', outplayed: '#c79bf2' }
const BODY: Record<BossKey, React.ReactNode> = {
  tactic: <path d="M14 112Q8 40 40 26L30 4l28 16q50-2 50 52 0 24-8 40l-14-10-14 12-14-12-16 12-14-12z" />,
  hung: <><path d="M20 116V60q0-40 40-40t40 40v56l-13-10-13 10-14-10-14 10-13-10z" /><path d="M20 50h80v18H20z" className="rook-dark" /></>,
  endgame: <><path d="M12 116V46l16-22h64l16 22v70z" /><path d="M36 92h48v12H36z" className="rook-dark" /><path d="M42 92v6m12-6v6m12-6v6m12-6v6" className="teeth" /></>,
  opening: <><path d="M16 116V34L28 16l12 14 20-18 20 18 12-14 12 18v82H78V96a18 18 0 0 0-36 0v20z" /></>,
  outplayed: <path d="M60 16c30 0 44 16 44 38 0 14-8 20-8 30s12 14 12 24-10 10-16 4-10-4-14 2-12 6-18 0-14-6-18 0-14 4-18-2 8-14 8-28-16-14-16-30c0-22 14-38 44-38z" />,
}

/** What they say when you hit them. */
export const OUCH = ['Ouch!', 'Oof!', 'Hey!', 'Not fair!', 'Argh!']
/** What they say at the start of a position. */
export const TAUNT = ['I got you here before.', 'You know this one. Or do you?', 'I like this position.', 'Take your time. I have.', 'Go on, surprise me.']

/** A boss. `hurt` closes its eyes, `beaten` knocks it out, `gloat` makes it jump for joy. */
export function Monster({ boss, state }: { boss: BossKey; state?: 'hurt' | 'beaten' | 'locked' | 'gloat' }) {
  const shut = state === 'hurt' || state === 'beaten'
  return (
    <svg className="monster" data-state={state} viewBox="0 0 120 124" aria-hidden="true">
      <g fill={state === 'locked' ? '#6d5480' : COLOR[boss]}>{BODY[boss]}</g>
      {shut
        ? <path d="M40 53l12 12m0-12L40 65M70 53l12 12m0-12L70 65" className="rook-line" />
        : <>
            <circle cx="46" cy="59" r="8" fill="#fff" /><circle cx="76" cy="59" r="8" fill="#fff" />
            <circle cx="48" cy="60" r="4" className="rook-dark" /><circle cx="74" cy="60" r="4" className="rook-dark" />
            <path d="M34 44l18 6M88 44l-18 6" className="rook-line" />
          </>}
      {state === 'gloat' && boss !== 'endgame' && <path d="M44 80q16 18 32 0z" className="rook-dark" />}
      {boss === 'tactic' && state !== 'gloat' && <path d="M44 82h32l-6 10-10-6-10 6z" className="rook-dark" />}
      {boss === 'outplayed' && state !== 'gloat' && <path d="M48 82q12-8 24 0" className="rook-line" />}
    </svg>
  )
}
