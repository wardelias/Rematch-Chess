// Copies the Stockfish build and its licence into public/, where the site loads it as a Web Worker.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const root = dirname(createRequire(import.meta.url).resolve('stockfish/package.json'))
mkdirSync('public/engine', { recursive: true })
for (const file of ['bin/stockfish-19-lite-single.js', 'bin/stockfish-19-lite-single.wasm', 'Copying.txt']) {
  copyFileSync(join(root, file), join('public/engine', file.split('/').pop()))
}
