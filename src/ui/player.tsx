import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { GameDetail, GameSummary, TimeClass } from '../core/types.ts'
import type { Coaching } from '../core/coach.ts'
import { topHabits, type CoachData } from '../core/habits.ts'
import type { PastGame } from '../core/history.ts'
import type { Lesson } from '../core/lesson.ts'
import { fixOpening } from '../core/openings.ts'
import { ANALYSIS_VERSION } from '../core/analyze.ts'
import { analyzer, coachKey } from '../data/analyzer.ts'
import { ChessComError, findPlayer } from '../data/chesscom.ts'
import { db, gameKey } from '../data/db.ts'
import { fetchWords, loadWords } from '../data/words.ts'

export interface PlayerData {
  /** Also the storage key for training progress. */
  id: string
  name: string
  sample: boolean
  timeClass: TimeClass
  /** Null while loading. Newest first. */
  games: GameSummary[] | null
  /** A year of history and repeated moves. Null until it arrives. */
  coach: CoachData | null
  /** Words for the habits, written by the AI coach. Null while there are none. */
  words: Coaching | null
  /** The AI coach is writing right now. */
  writing: boolean
  error: string | null
  setTimeClass(tc: TimeClass): void
  detail(id: string): Promise<GameDetail | null>
  /** The year of games with their first moves. */
  past(): Promise<PastGame[]>
  /** The first lessons, which come with the sample. */
  lessons(): Promise<Record<string, Lesson>>
}

const Context = createContext<PlayerData | null>(null)
export const usePlayer = () => useContext(Context)!
export const useProgress = () => useSyncExternalStore(analyzer.subscribe, analyzer.get)

export function PlayerProvider({ id, children }: { id: string; children: ReactNode }) {
  const [player, setPlayer] = useState<{ name: string; timeClass: TimeClass } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timeClass = player?.timeClass ?? 'rapid'

  useEffect(() => {
    const abort = new AbortController()
    void (async () => {
      try {
        const saved = await db.players.get(id)
        // A shared link can open a player this device hasn't seen yet.
        const name = saved?.name ?? (await findPlayer(id, abort.signal))
        const next = { name, timeClass: saved?.timeClass ?? 'rapid' as const }
        await db.players.put({ key: id, ...next, openedAt: Date.now() })
        if (!abort.signal.aborted) setPlayer(next)
      } catch (e) {
        if (!abort.signal.aborted) setError(e instanceof ChessComError ? e.message : 'This browser is blocking local storage, which Rematch needs to save your results.')
      }
    })()
    return () => abort.abort()
  }, [id])

  const known = player !== null
  useEffect(() => {
    if (!known) return
    analyzer.start(id, timeClass)
    return () => analyzer.stop()
  }, [id, known, timeClass])

  const games = useSavedGames(id, timeClass)
  const { coach, settled } = useProgress()
  const { words, writing } = useWords(id, settled ? coach : null)
  const value = useMemo<PlayerData>(() => ({
    id, name: player?.name ?? id, sample: false, timeClass, games, coach, words, writing, error,
    setTimeClass(tc) {
      void db.players.update(id, { timeClass: tc })
      setPlayer((p) => p && { ...p, timeClass: tc })
    },
    detail: async (g) => (await db.details.get(gameKey(id, g)))?.detail ?? null,
    past: async () => (await db.past.get(coachKey(id, timeClass)))?.games ?? [],
    lessons: async () => ({}),
  }), [id, player, timeClass, games, coach, words, writing, error])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

/** Shows saved words at once and asks for new ones once the habits to work on first are known. */
function useWords(id: string, settled: CoachData | null) {
  const [words, setWords] = useState<Coaching | null>(null)
  const [writing, setWriting] = useState(false)
  useEffect(() => { loadWords(id).then(setWords, () => {}) }, [id])
  const ready = settled !== null
  useEffect(() => {
    if (!ready) return
    const abort = new AbortController()
    // Without an answer the app's own text stays, so there's nothing to report.
    fetchWords(id, topHabits(settled.habits), abort.signal, () => { if (!abort.signal.aborted) setWriting(true) })
      .then((w) => { if (w && !abort.signal.aborted) setWords(w) }, () => {})
      .finally(() => { if (!abort.signal.aborted) setWriting(false) })
    return () => { abort.abort(); setWriting(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ready])
  return { words, writing }
}

/** Rereads saved games as the analyzer finishes them, at most about once a second. */
function useSavedGames(id: string, timeClass: TimeClass) {
  const { done, phase } = useProgress()
  const [state, setState] = useState<{ of: string; games: GameSummary[] } | null>(null)
  const next = useRef(0)
  const of = `${id}|${timeClass}`
  useEffect(() => {
    let live = true
    const t = setTimeout(async () => {
      const started = performance.now()
      const rows = await db.games.where('player').equals(id).toArray()
      // Large histories take longer to read, so leave proportionally longer gaps.
      next.current = performance.now() + Math.max(900, 15 * (performance.now() - started))
      if (!live) return
      const games = rows.map((r) => r.summary).filter((g) => g.timeClass === timeClass && g.version === ANALYSIS_VERSION)
      // Games saved before opening names were fixed.
      for (const g of games) g.opening = fixOpening(g.opening)
      setState({ of, games: games.sort((a, b) => b.endTime - a.endTime) })
    }, Math.max(0, next.current - performance.now()))
    return () => { live = false; clearTimeout(t) }
  }, [id, timeClass, of, done, phase])
  return state?.of === of ? state.games : null
}

type Sample = { name: string; games: GameSummary[]; coach: CoachData; words: Coaching }
let sampleGames: Promise<Sample> | null = null
let sampleOpenings: Promise<{ moves: string[]; lessons: Record<string, Lesson> }> | null = null
let sampleDetails: Promise<Map<string, GameDetail>> | null = null
const load = async <T,>(file: string): Promise<T> => {
  const res = await fetch(`${import.meta.env.BASE_URL}sample/${file}`)
  if (!res.ok) throw new Error(`${res.status} loading ${file}`)
  return res.json()
}
/** Also called when the pointer reaches the sample button, so the page opens at once. */
export const loadSample = () => (sampleGames ??= Promise.all([load<{ name: string; games: GameSummary[] }>('games.json'), load<CoachData>('coach.json'), load<Coaching>('words.json')])
  .then(([s, coach, words]) => ({ ...s, coach, words })).catch((e) => { sampleGames = null; throw e }))

const loadOpenings = () => (sampleOpenings ??= load<{ moves: string[]; lessons: Record<string, Lesson> }>('openings.json').catch((e) => { sampleOpenings = null; throw e }))

export function SampleProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Sample | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { loadSample().then(setData, () => setError('The sample games didn\'t load. Refresh the page to try again.')) }, [])
  const value = useMemo<PlayerData>(() => ({
    id: '*sample', name: data?.name ?? '…', sample: true, timeClass: 'rapid', games: data?.games ?? null, coach: data?.coach ?? null, words: data?.words ?? null, writing: false, error,
    setTimeClass() {},
    async detail(id) {
      sampleDetails ??= load<GameDetail[]>('details.json').then((d) => new Map(d.map((x) => [x.id, x])))
      return (await sampleDetails).get(id) ?? null
    },
    async past() {
      const { moves } = await loadOpenings()
      return (data?.coach.history ?? []).map((g, i) => ({ ...g, url: '', line: moves[i].split(' ') }))
    },
    lessons: async () => (await loadOpenings()).lessons,
  }), [data, error])
  return <Context.Provider value={value}>{error && <p className="problem" role="alert">{error}</p>}{children}</Context.Provider>
}
