export type Mood = 'ok' | 'win' | 'sad'

const MOUTH = {
  ok: <path d="M51 73q9 7 18 0" className="coach-line" />,
  win: <path d="M46 70q14 18 28 0z" className="coach-dark" />,
  sad: <path d="M50 78q10-10 20 0" className="coach-line" />,
}

/** The rook who talks you through a position. */
export function Coach({ mood }: { mood: Mood }) {
  return (
    <svg className="coach" data-mood={mood} viewBox="0 0 120 130" aria-hidden="true">
      <ellipse cx="60" cy="123" rx="42" ry="6" className="coach-shadow" />
      <path d="M24 10h18v13h9V10h18v13h9V10h18v28l-10 10v44l12 14v14H22v-14l12-14V48L24 38z" className="coach-body" />
      <path d="M78 10h18v28l-10 10v44l12 14v14H80V60z" className="coach-shade" />
      <g className="coach-eyes">
        <circle cx="48" cy="58" r="9" /><circle cx="72" cy="58" r="9" />
        <circle cx="50" cy="59" r="4.5" className="coach-dark" /><circle cx="74" cy="59" r="4.5" className="coach-dark" />
      </g>
      {mood === 'sad' && <path d="M37 47l12 4M83 47l-12 4" className="coach-line" />}
      {MOUTH[mood]}
    </svg>
  )
}
