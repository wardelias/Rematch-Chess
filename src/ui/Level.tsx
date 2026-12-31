import { Link } from 'wouter'
import { levelOf, streak, thisWeek, type DayState } from '../core/levels.ts'
import { plural } from './format.ts'
import { usePlay } from './hooks.ts'
import { Tick } from './Tick.tsx'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const STATE: Record<DayState, string> = { trained: 'trained', rest: 'rest day', today: 'today', ahead: 'still to come', off: 'day off' }

/** Level, stars and this week's training. Only shows up once there's something to show. */
export function Level({ id, solved }: { id: string; solved: number }) {
  const play = usePlay(id)
  if (!play?.days?.length) return null
  const now = new Date()
  const run = streak(play.days, now)
  return (
    <section className="level" aria-label="Your training">
      <Xp xp={play.xp ?? 0} stars={play.stars} />
      <div>
        <ul className="week">{thisWeek(play.days, now).map((d, i) => (
          <li key={d.key} data-state={d.state} aria-label={`${DAYS[i]}: ${STATE[d.state]}`}><span aria-hidden="true">{DAYS[i][0]}</span></li>
        ))}</ul>
        <p>{run > 1 ? <><b>{run}-day streak.</b> One rest day a week is free.</> : run ? 'Good start. One rest day a week is free.' : 'Any day is a good day to start.'}</p>
        {solved > 0 && <p><Tick /> <Link href="/solved">{plural(solved, 'position')} solved</Link></p>}
      </div>
    </section>
  )
}

export function Xp({ xp, stars }: { xp: number; stars?: number }) {
  const { level, into, size } = levelOf(xp)
  return (
    <div className="xp">
      <b className="xp-level" aria-hidden="true">{level}</b>
      <div>
        <p><strong>Level {level}</strong> <span>{size - into} XP to go{stars ? `, ${plural(stars, 'star')}` : ''}</span></p>
        <div className="meter"><i style={{ width: `${(100 * into) / size}%` }} /></div>
      </div>
    </div>
  )
}

export function Stars({ count }: { count: number }) {
  return (
    <div className="stars" role="img" aria-label={`${count} of 3 stars`}>
      {[1, 2, 3].map((n) => <svg key={n} viewBox="0 0 24 24" data-on={n <= count || undefined} style={{ '--n': n } as React.CSSProperties}><path d="M12 2l3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8l-6.3 3.6 1.5-7.1L1.8 9.4 9 8.6z" /></svg>)}
    </div>
  )
}
