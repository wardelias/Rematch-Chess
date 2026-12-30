import { useEffect } from 'react'
import { Link } from 'wouter'
import { planDay, weekPlan, type PlanStep } from '../core/coach.ts'
import type { Habit } from '../core/habits.ts'
import { dayKey } from '../core/levels.ts'
import { habitSet } from '../core/training.ts'
import { updatePlay } from '../data/schedule.ts'
import { usePlay } from './hooks.ts'
import { usePlayer } from './player.tsx'

/** Seven days of training, starting the first time it's seen. */
export function Week({ habits }: { habits: Habit[] }) {
  const { id, words } = usePlayer()
  const play = usePlay(id)
  const now = new Date()
  const today = planDay(play?.planFrom, now)
  const start = play !== null && today === null && habits.length > 0
  useEffect(() => { if (start) updatePlay(id, () => ({ planFrom: dayKey(new Date()) })).catch(console.error) }, [id, start])
  if (!habits.length || !play) return null
  const days = weekPlan(habits, words)
  const at = today ?? 0
  const trained = new Set(play.days)
  const date = (i: number) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i - at))
  const link = (s: PlanStep) => (s.kind === 'habit' ? `/train/${habitSet(habits[s.finding])}` : s.kind === 'boss' ? '/bosses' : s.kind === 'five' ? '/train' : null)
  return (
    <section>
      <h2>Your week</h2>
      <ol className="plan">
        {days.map((d, i) => {
          const href = link(d.step)
          return (
            <li key={i} data-now={i === at || undefined} data-done={trained.has(date(i)) || undefined} aria-current={i === at ? 'date' : undefined}>
              <span className="plan-day" aria-label={`Day ${i + 1}${trained.has(date(i)) ? ', trained' : ''}`}>{i + 1}</span>
              <div>
                <b>{d.title}</b>
                {i === at && <p>{d.text}</p>}
              </div>
              {i === at && href && <Link href={href} className="button">Go</Link>}
            </li>
          )
        })}
      </ol>
      {days.some((d) => d.ai) && <p className="basis">Claude wrote these words. The moves and numbers come from Stockfish and your games.</p>}
    </section>
  )
}
