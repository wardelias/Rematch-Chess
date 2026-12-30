import { UciEngine } from '../core/uci.ts'

export function startEngine(hashMb = 32): Promise<UciEngine> {
  const worker = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`)
  return new Promise((resolve, reject) => {
    worker.onerror = (e) => reject(new Error(e.message || 'The chess engine failed to load.'))
    new UciEngine({
      send: (line) => worker.postMessage(line),
      onLine: (handler) => (worker.onmessage = (e) => String(e.data).split('\n').forEach((l) => handler(l.trim()))),
      close: () => worker.terminate(),
    }).init(hashMb).then(resolve, reject)
  })
}

/** Leaves a core free for the page itself, and goes easy on phones. */
export function engineCount(): number {
  const cores = navigator.hardwareConcurrency || 2
  const phone = matchMedia('(pointer: coarse)').matches
  return Math.max(1, Math.min(phone ? 2 : 6, cores - 1))
}
