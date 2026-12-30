import type { Habit } from '../core/habits.ts'
import type { Report } from '../core/report.ts'
import { habitHeadline } from '../core/story.ts'
import { playOn } from './moves.ts'
import { PIECE } from './pieces.ts'
import { moveWords } from '../core/words.ts'
import logo from './logo.svg'

const W = 1200
const H = 630
const PAD = 64
const C = { bg: '#2b1a38', card: '#3d284d', deep: '#1d1027', ink: '#fff6ec', dim: '#d3bfd9', hot: '#ff7452', light: '#f7e6d0', dark: '#b9788c', good: '#2f9a74', bad: '#ff5d73' }
const display = (size: number) => `600 ${size}px "Fredoka Variable", sans-serif`
const text = (size: number) => `700 ${size}px "Nunito Variable", sans-serif`

export interface ShareText { title: string; line: string }

/** The player shares it, so it speaks as the player. */
const asMe = (s: string) => s.replace(/\byou were\b/g, 'I was').replace(/\byou are\b/gi, 'I am').replace(/\bYou've\b/g, 'I\'ve').replace(/\byour\b/g, 'my').replace(/\bYour\b/g, 'My').replace(/\byou\b/gi, 'I')

/** One true finding, told lightly: the top habit, otherwise the verdict. */
export function shareText(report: Report, habit: Habit | null): ShareText {
  if (habit) {
    const count = `${habit.times} of ${habit.visits} times.`
    const best = capitalFirst(moveWords(playOn(habit.mistake.fen, habit.mistake.bestUci)!.move))
    const joke = habit.free ? `The ${habit.free} has stopped worrying.` : habit.times === habit.visits ? 'At least I\'m consistent.' : 'My opponents say thanks.'
    return { title: asMe(habitHeadline(habit)), line: `Same position, same move, ${count} ${best} was right there. ${joke}` }
  }
  const { cause, title } = report.verdict
  return { title: asMe(title), line: cause ? `${cause.examples.length} of my last ${report.record.loss} losses. My opponents say thanks.` : '' }
}
const capitalFirst = (s: string) => s[0].toUpperCase() + s.slice(1)

function wrap(ctx: CanvasRenderingContext2D, words: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of words.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word } else line = next
  }
  return [...lines, line]
}

const image = (src: string) => new Promise<HTMLImageElement>((ok, no) => {
  const img = new Image()
  img.onload = () => ok(img)
  img.onerror = () => no(new Error('Couldn\'t draw the card'))
  img.src = src
})

async function drawBoard(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, habit: Habit['mistake']) {
  const cell = size / 8
  const flip = habit.side === 'b'
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, size, size, 18)
  ctx.clip()
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { ctx.fillStyle = (r + c) % 2 ? C.dark : C.light; ctx.fillRect(x + c * cell, y + r * cell, cell + 0.5, cell + 0.5) }
  const jobs: Promise<void>[] = []
  habit.fen.split(' ')[0].split('/').forEach((row, r) => {
    let c = 0
    for (const ch of row) {
      if (/\d/.test(ch)) { c += Number(ch); continue }
      const code = (ch === ch.toLowerCase() ? 'b' : 'w') + ch.toLowerCase()
      const [px, py] = flip ? [7 - c, 7 - r] : [c, r]
      // Images need a size of their own before a canvas can draw them everywhere.
      const src = PIECE[code].slice(5, -2).replace('%20viewBox', '%20width%3D%22180%22%20height%3D%22180%22%20viewBox')
      jobs.push(image(src).then((img) => ctx.drawImage(img, x + px * cell, y + py * cell, cell, cell)))
      c++
    }
  })
  await Promise.all(jobs)
  const mid = (sq: string) => { const c = 'abcdefgh'.indexOf(sq[0]); const r = 8 - Number(sq[1]); return [x + ((flip ? 7 - c : c) + 0.5) * cell, y + ((flip ? 7 - r : r) + 0.5) * cell] }
  for (const [uci, color] of [[habit.uci, C.bad], [habit.bestUci, C.good]] as const) {
    const [x1, y1] = mid(uci.slice(0, 2))
    const [x2, y2] = mid(uci.slice(2, 4))
    const len = Math.hypot(x2 - x1, y2 - y1)
    const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len]
    const at = (along: number, off: number) => [x1 + ux * along - uy * off, y1 + uy * along + ux * off] as const
    const [w, head, neck] = [cell * 0.09, cell * 0.25, len - cell * 0.5]
    ctx.beginPath()
    for (const p of [at(cell * 0.3, w), at(neck, w), at(neck, head), at(len - cell * 0.08, 0), at(neck, -head), at(neck, -w), at(cell * 0.3, -w)]) ctx.lineTo(...p)
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
    ctx.strokeStyle = C.deep
    ctx.lineWidth = 2
    ctx.stroke()
  }
  ctx.restore()
}

/** Draws the finding as a 1200x630 image, the size link previews use. */
export async function drawShareCard(report: Report, habit: Habit | null, name: string): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(display(64)), document.fonts.load(text(28))])
  const canvas = document.createElement('canvas')
  canvas.width = W * 2
  canvas.height = H * 2
  const ctx = canvas.getContext('2d')!
  ctx.scale(2, 2)
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'

  const { title, line } = shareText(report, habit)
  const position = habit?.mistake ?? report.verdict.cause?.examples.flatMap(({ game, ply }) => game.errors.filter((m) => m.ply === ply && m.bestUci))[0]
  const size = 446
  const width = position ? W - PAD * 2 - size - 52 : W - PAD * 2
  if (position) {
    ctx.fillStyle = C.deep
    ctx.beginPath()
    ctx.roundRect(W - PAD - size, 92 + 8, size, size, 18)
    ctx.fill()
    await drawBoard(ctx, W - PAD - size, 92, size, position)
  }

  ctx.fillStyle = C.hot
  ctx.font = display(34)
  ctx.fillText(name, PAD, 118)
  ctx.font = text(27)
  const below = wrap(ctx, line, width)
  let big = 76
  let lines: string[]
  // The headline gets smaller until everything fits above the logo.
  const end = () => 148 + big * 0.9 + lines.length * big * 1.08 + (below.length - 1) * 38
  do { ctx.font = display(big); lines = wrap(ctx, title, width) } while ((lines.length > 4 || end() > H - 112 || lines.some((l) => ctx.measureText(l).width > width)) && --big > 40)
  let y = 142 + big * 0.9
  ctx.fillStyle = C.ink
  for (const l of lines) { ctx.fillText(l, PAD, y); y += big * 1.08 }
  ctx.fillStyle = C.dim
  ctx.font = text(27)
  y += 6
  for (const l of below) { ctx.fillText(l, PAD, y); y += 38 }

  ctx.fillStyle = C.dim
  ctx.font = text(20)
  const mark = await image(logo)
  const wide = (46 * mark.width) / mark.height
  ctx.drawImage(mark, PAD, H - 76, wide, 46)
  ctx.fillText('Not affiliated with Chess.com.', PAD + wide + 24, H - 42)
  return canvas
}
