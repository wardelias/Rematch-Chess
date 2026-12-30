import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { UciEngine } from '../src/core/uci.ts'

const enginePath = createRequire(import.meta.url).resolve('stockfish/bin/stockfish-19-lite-single.js')

/** The same Stockfish build the website uses, run as a child process. */
export function startEngine(hashMb = 32): Promise<UciEngine> {
  const child = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'inherit'] })
  let buffer = ''
  return new UciEngine({
    send: (line) => child.stdin.write(line + '\n'),
    onLine: (handler) =>
      child.stdout.on('data', (chunk) => {
        buffer += chunk
        const lines = buffer.split('\n')
        buffer = lines.pop()!
        for (const l of lines) handler(l.trim())
      }),
    close: () => child.kill(),
  }).init(hashMb)
}
