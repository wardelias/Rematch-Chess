import type { Report } from '../core/report.ts'
import { dateRange, plural } from './format.ts'

const W = 1200
const H = 630
const PAD = 72
const INK = '#11151c'
const PAPER = '#ffffff'
const MUTED = '#a4afc0'
const BLUE = '#5b9bff'
const text = (weight: number, size: number) => `${weight} ${size}px "Sofia Sans Variable", sans-serif`
const display = (size: number) => `800 ${size}px "Sofia Sans Extra Condensed Variable", sans-serif`

function wrap(ctx: CanvasRenderingContext2D, words: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of words.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word } else line = next
  }
  return [...lines, line]
}

/** Draws the verdict and top three causes as a 1200x630 image, the size link previews use. */
export async function drawShareCard(report: Report, name: string, timeClass: string): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(display(110)), document.fonts.load(text(400, 28)), document.fonts.load(text(700, 28))])
  const canvas = document.createElement('canvas')
  canvas.width = W * 2
  canvas.height = H * 2
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'

  ctx.fillStyle = PAPER
  ctx.font = text(700, 28)
  ctx.fillText(name, PAD, 84)
  ctx.fillStyle = MUTED
  ctx.font = text(400, 24)
  ctx.textAlign = 'right'
  ctx.fillText(`${plural(report.games, `rated ${timeClass} game`)}, ${dateRange(report.from, report.to)}`, W - PAD, 84)
  ctx.textAlign = 'left'

  // Every verdict fits on one line once it is small enough.
  ctx.fillStyle = PAPER
  let size = 124
  do ctx.font = display(size); while (ctx.measureText(report.verdict.title).width > W - PAD * 2 && --size > 60)
  let y = 112 + size
  ctx.fillText(report.verdict.title, PAD, y)

  const cause = report.verdict.cause!
  const losses = report.record.loss
  const evidence = `${cause.examples.length} of ${losses} losses. ${cause.meaning}`
  ctx.fillStyle = MUTED
  y += 72
  let small = 28
  do ctx.font = text(400, small); while (ctx.measureText(evidence).width > W - PAD * 2 && --small > 21)
  for (const line of wrap(ctx, evidence, W - PAD * 2)) { ctx.fillText(line, PAD, y); y += small * 1.35 }

  const top = report.what.slice(0, 3)
  const most = Math.max(...top.map((c) => c.examples.length))
  let row = H - 88 - top.length * 46
  ctx.fillStyle = PAPER
  ctx.font = text(700, 24)
  ctx.fillText('What decided the losses', PAD, row - 22)
  for (const c of top) {
    ctx.fillStyle = PAPER
    ctx.font = text(400, 26)
    ctx.fillText(c.title, PAD, row + 22)
    const bar = (520 * c.examples.length) / most
    ctx.fillStyle = BLUE
    ctx.beginPath()
    ctx.roundRect(PAD + 250, row + 2, bar, 22, [0, 4, 4, 0])
    ctx.fill()
    ctx.fillStyle = PAPER
    ctx.fillText(`${c.examples.length} of ${losses}${c.early ? ' (early sign)' : ''}`, PAD + 250 + bar + 14, row + 22)
    row += 46
  }

  ctx.fillStyle = MUTED
  ctx.font = text(400, 20)
  ctx.fillText('Made with Rematch. Not affiliated with Chess.com.', PAD, H - 44)
  return canvas
}

export async function downloadShareCard(report: Report, name: string, timeClass: string) {
  const canvas = await drawShareCard(report, name, timeClass)
  const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('No image'))), 'image/png'))
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `rematch-${name.toLowerCase()}.png`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
