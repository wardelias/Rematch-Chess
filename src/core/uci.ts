import { fromUci } from './score.ts'

/** A running Stockfish process or Web Worker. */
export interface Transport {
  send(line: string): void
  onLine(handler: (line: string) => void): void
  close(): void
}

export interface Evaluation {
  /** White's view, see score.ts. */
  score: number
  pv: string[]
  depth: number
}

export interface Limit {
  depth: number
  nodes?: number
}

export class UciEngine {
  private transport: Transport
  private waiting: { prefix: string; resolve: (line: string) => void } | null = null
  private lastInfo = ''
  private chain: Promise<unknown> = Promise.resolve()

  constructor(transport: Transport) {
    this.transport = transport
    transport.onLine((line) => {
      if (line.startsWith('info ') && line.includes(' score ') && !line.includes('bound ')) this.lastInfo = line
      if (this.waiting && line.startsWith(this.waiting.prefix)) {
        const { resolve } = this.waiting
        this.waiting = null
        resolve(line)
      }
    })
  }

  private ask(command: string, prefix: string): Promise<string> {
    const answer = new Promise<string>((resolve) => (this.waiting = { prefix, resolve }))
    this.transport.send(command)
    return answer
  }

  async init(hashMb = 32): Promise<this> {
    await this.ask('uci', 'uciok')
    this.transport.send(`setoption name Hash value ${hashMb}`)
    await this.ask('isready', 'readyok')
    return this
  }

  async newGame(): Promise<void> {
    this.transport.send('ucinewgame')
    await this.ask('isready', 'readyok')
  }

  /** Calls are queued, so overlapping requests are safe. */
  evaluate(fen: string, limit: Limit): Promise<Evaluation> {
    const run = async () => {
      this.lastInfo = ''
      this.transport.send(`position fen ${fen}`)
      await this.ask(`go depth ${limit.depth}${limit.nodes ? ` nodes ${limit.nodes}` : ''}`, 'bestmove')
      return parseInfo(this.lastInfo, fen.split(' ')[1] === 'w')
    }
    const next = this.chain.then(run, run)
    this.chain = next.catch(() => {})
    return next
  }

  close() {
    this.transport.close()
  }
}

export function parseInfo(line: string, whiteToMove: boolean): Evaluation {
  const score = /score (cp|mate) (-?\d+)/.exec(line)
  const pv = / pv (.+)$/.exec(line)
  const depth = / depth (\d+)/.exec(line)
  if (!score) throw new Error(`Engine gave no score: "${line}"`)
  return {
    score: fromUci(score[1] as 'cp' | 'mate', Number(score[2]), whiteToMove),
    pv: pv ? pv[1].trim().split(/\s+/) : [],
    depth: depth ? Number(depth[1]) : 0,
  }
}
