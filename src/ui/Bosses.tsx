import { useMemo } from 'react'
import { Link } from 'wouter'
import { BOSS_MIN, buildBosses, type Boss } from '../core/bosses.ts'
import { useTraining } from './hooks.ts'
import { BOSS, Monster } from './Monster.tsx'
import { usePlayer } from './player.tsx'

const COUNT = ['Nothing keeps', 'One thing keeps', 'Two things keep', 'Three things keep', 'Four things keep', 'Five things keep']

export function Bosses() {
  const { id, games } = usePlayer()
  const training = useTraining(id)
  const bosses = useMemo(() => (training ? buildBosses(games ?? [], training.progress, training.roster) : []), [games, training])
  if (!training) return <p className="quiet">Waking the bosses…</p>
  if (!bosses.length) return <div className="narrow"><h1>No bosses yet</h1><p>A boss shows up after {BOSS_MIN} losses of the same kind. <Link href="/">Back to Coach</Link></p></div>
  const left = bosses.filter((b) => b.state !== 'beaten').length
  return (
    <>
      <h1>{left ? `${COUNT[left]} beating you` : 'Every boss is beaten'}</h1>
      <p className="lead">{left ? 'Every position you solve takes a bite out of the boss. Each one comes from a game you lost.' : 'New ones show up as you play more games.'}</p>
      <ul className="bosses">{bosses.map((b) => <li key={b.key}><BossCard boss={b} /></li>)}</ul>
    </>
  )
}

function BossCard({ boss: b }: { boss: Boss }) {
  const { name, about } = BOSS[b.key]
  const total = b.positions.length
  const body = (
    <>
      <Monster boss={b.key} state={b.state === 'open' ? undefined : b.state} />
      <div>
        <h2>{name}</h2>
        <p>{about}</p>
        <div className="meter" data-boss=""><i style={{ width: `${(100 * b.left) / total}%` }} /></div>
        <p>{b.state === 'beaten' ? <em data-tone="good">Beaten!</em> : b.state === 'locked' ? 'Beat the one before to get here' : `${b.left} of ${total} positions left`}</p>
      </div>
    </>
  )
  return b.state !== 'locked' ? <Link href={`/train/boss-${b.key}`} className="boss" data-state={b.state}>{body}</Link> : <div className="boss" data-state={b.state}>{body}</div>
}
