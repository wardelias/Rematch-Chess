import { useEffect, useRef, useState } from 'react'
import { still } from './moves.ts'

/** The player's win chance. Null hides it, so it can't give an answer away. Once shown, it moves there from `from`. */
export function Chance({ value, from, floor }: {
  value: number | null
  /** Where the win chance stood before the move. */
  from?: number
  /** A line to stay above. */
  floor?: number
}) {
  const target = value === null ? null : Math.round(value)
  const [shown, setShown] = useState(target)
  const last = useRef(target)
  useEffect(() => {
    const start = last.current ?? (from === undefined ? null : Math.round(from))
    last.current = target
    if (target === null || start === null || start === target || still()) { setShown(target); return }
    let frame = 0
    const begun = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - begun) / 700))
      setShown(Math.round(start + (target - start) * (1 - (1 - t) ** 3)))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    setShown(start)
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, from])
  return (
    <div className="chance" data-level={shown === null ? undefined : shown >= 60 ? 'good' : shown >= 40 ? 'even' : 'bad'}>
      <span>Your win chance</span>
      <div><i style={{ width: `${shown ?? 0}%` }} />{floor !== undefined && <u style={{ left: `${floor}%` }} />}</div>
      <b>{shown === null ? '?' : `${shown}%`}</b>
    </div>
  )
}
