/** The player's win chance. Null hides it, so it can't give an answer away. */
export function Chance({ value }: { value: number | null }) {
  const shown = value === null ? null : Math.round(value)
  return (
    <div className="chance" data-level={shown === null ? undefined : shown >= 60 ? 'good' : shown >= 40 ? 'even' : 'bad'}>
      <span>Your win chance</span><div><i style={{ width: `${shown ?? 0}%` }} /></div><b>{shown === null ? '?' : `${shown}%`}</b>
    </div>
  )
}
