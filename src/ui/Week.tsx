import { useEffect } from 'react'
import { Link } from 'wouter'
import { planDay, planDone, weekPlan, type PlanStep } from '../core/coach.ts'
import { isCurrent, type Habit } from '../core/habits.ts'
import { dayKey } from '../core/levels.ts'
import { habitSet } from '../core/training.ts'
import { updatePlay } from '../data/schedule.ts'
import { usePlay, type Training } from './hooks.ts'
import { usePlayer } from './player.tsx'
import { Tick } from './Tick.tsx'

/** Seven days of training, starting the first time it's seen. Tasks stay in the list once they're done. */
export function Week({ habits, training: { progress } }: { habits: Habit[]; training: Training }) {
  const { id, words, coach } = usePlayer()
  const play = usePlay(id)
  const now = new Date()
  const today = planDay(play?.planFrom, now)
  const solved = (h: Habit | undefined) => Boolean(h && progress.get(h.key)?.solved)
  const current = habits.filter(isCurrent)
  // A plan keeps its habits all week. The next one is about habits that aren't solved yet.
  const start = play !== null && today === null && current.length > 0
  const keep = play !== null && today !== null && !play.planOf && current.length > 0
  useEffect(() => {
    if (!start && !keep) return
    const of = (keep ? current : current.filter((h) => !solved(h))).slice(0, 5).map((h) => h.id)
    updatePlay(id, () => (keep ? { planOf: of } : { planFrom: dayKey(new Date()), planOf: of })).catch(console.error)
    // Runs once for each new plan, not for every change in the habits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, start, keep])
  if (!habits.length || !play?.planOf) return null
  const mine = play.planOf.map((of) => habits.find((h) => h.id === of))
  const days = weekPlan(mine, words)
  const at = today ?? 0
  const dates = days.map((_, i) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i - at)))
  const last = Math.max(0, ...(coach?.history ?? []).map((g) => g.endTime))
  const done = planDone(days.map((d) => d.step), { dates, solved: (i) => solved(mine[i]), fives: play.fives ?? [], fights: play.fights ?? [], lastGame: last ? dayKey(new Date(last * 1000)) : null })
  const count = done.filter(Boolean).length
  const link = (s: PlanStep) => (s.kind === 'habit' ? `/train/${habitSet(mine[s.finding]!)}` : s.kind === 'boss' ? '/bosses' : s.kind === 'five' ? '/train' : null)
  return (
    <section>
      <h2>Your week</h2>
      <p className="lead">{count === days.length ? 'All done. A new plan starts when this week is over.' : `${count} of ${days.length} tasks done.`}</p>
      <ol className="plan">
        {days.map((d, i) => {
          const href = link(d.step)
          return (
            <li key={i} data-now={i === at || undefined} data-done={done[i] || undefined} aria-current={i === at ? 'date' : undefined}>
              <span className="plan-day" aria-label={`Day ${i + 1}`}>{done[i] ? <Tick /> : i + 1}</span>
              <div>
                <b>{d.title}</b>
                {i === at && <p>{d.text}</p>}
              </div>
              {done[i] ? <span className="plan-done">Done</span> : i <= at && href && <Link href={href} className="button">{i === at ? 'Go' : 'Catch up'}</Link>}
            </li>
          )
        })}
      </ol>
      {days.some((d) => d.ai) && <p className="basis">Claude wrote this plan from your repeated moves.</p>}
    </section>
  )
}
