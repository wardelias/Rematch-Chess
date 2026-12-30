import { useEffect, useRef, useState } from 'react'
import type { Habit } from '../core/habits.ts'
import type { Report } from '../core/report.ts'
import { drawShareCard, shareText } from './share-card.ts'

/** Makes the share card and shows it before anything is saved or sent. */
export function Share({ report, habit, name }: { report: Report; habit: Habit | null; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [card, setCard] = useState<{ url: string; file: File } | 'busy' | 'failed' | null>(null)
  const url = card && typeof card === 'object' ? card.url : null
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const file = card && typeof card === 'object' ? card.file : null
  const canSend = Boolean(file && navigator.canShare?.({ files: [file] }))

  const open = async () => {
    setCard('busy')
    dialog.current!.showModal()
    try {
      const canvas = await drawShareCard(report, habit, name)
      const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('No image'))), 'image/png'))
      setCard({ url: URL.createObjectURL(blob), file: new File([blob], `rematch-${name.toLowerCase()}.png`, { type: 'image/png' }) })
    } catch (e) {
      console.error(e)
      setCard('failed')
    }
  }
  const { title, line } = shareText(report, habit)
  return (
    <>
      <button onClick={() => void open()}>Share</button>
      <dialog ref={dialog} className="share" aria-labelledby="share-title" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
        <div>
          <h2 id="share-title">Your share card</h2>
          <div className="share-image">
            {url ? <img src={url} alt={`${name}: ${title}. ${line}`} /> : <p className="quiet" role="status">{card === 'failed' ? 'The card couldn\'t be drawn. Try again.' : 'Drawing your card…'}</p>}
          </div>
          <p className="basis">It shows this finding and the username {name}. Nothing is sent until you do it.</p>
          <div className="acts">
            {url && <a className="button primary" href={url} download={file!.name}>Download</a>}
            {canSend && <button onClick={() => void navigator.share({ files: [file!] }).catch(() => {})}>Send</button>}
            {card === 'failed' && <button className="primary" onClick={() => void open()}>Try again</button>}
            <button onClick={() => dialog.current!.close()}>Close</button>
          </div>
        </div>
      </dialog>
    </>
  )
}
