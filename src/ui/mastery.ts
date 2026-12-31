import { useEffect, useMemo, useState } from 'react'
import { liveQuery } from 'dexie'
import { LINE_PLIES, type PastGame } from '../core/history.ts'
import { learnable, masteryKey, standing, winsWith, type Mastery, type Standing } from '../core/mastery.ts'
import { gamesIn, inOpening, openingStats, type OpeningStats } from '../core/repertoire.ts'
import { openingTrouble } from '../core/trouble.ts'
import { EARLY_SIGN } from '../core/report.ts'
import { loadMastery, saveReached } from '../data/mastery.ts'
import { loadSolved, type SolvedPosition } from '../data/schedule.ts'
import { usePlayer, useProgress } from './player.tsx'

/** The year of games with their first moves. Null while they load. */
export function usePast(): PastGame[] | null {
  const { past, coach } = usePlayer()
  const count = coach?.history.length ?? 0
  const [games, setGames] = useState<PastGame[] | null>(null)
  useEffect(() => {
    if (!count) return
    let live = true
    past().then((g) => live && setGames(g), (e) => { console.error(e); if (live) setGames([]) })
    return () => { live = false }
    // `past` changes with every analysed game, but what it returns only with the count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count])
  return games
}

/** What's saved for each opening, by lineKey, kept up to date. Null while it loads. */
export function useSavedMastery(id: string): Map<string, Mastery> | null {
  const [saved, setSaved] = useState<Map<string, Mastery> | null>(null)
  useEffect(() => {
    const sub = liveQuery(() => loadMastery(id)).subscribe({ next: setSaved, error: (e) => { console.error(e); setSaved(new Map()) } })
    return () => sub.unsubscribe()
  }, [id])
  return saved
}

export interface OpeningMastery extends Standing {
  saved: Mastery
  /** Trouble spots, and how many of them are solved. */
  spots: number
  solved: number
  /** Enough games were looked at to say that there are no mistakes to fix. */
  sound: boolean
  wins: number
}

/** How far the player has got with each of these openings. Null while it loads. */
export function useMastery(rows: OpeningStats[]): Map<string, OpeningMastery> | null {
  const { id, coach, games, sample } = usePlayer()
  const { phase } = useProgress()
  const saved = useSavedMastery(id)
  const past = usePast()
  const [cards, setCards] = useState<SolvedPosition[] | null>(null)
  useEffect(() => {
    let live = true
    loadSolved(id).catch((e) => { console.error(e); return [] }).then((c) => live && setCards(c))
    return () => { live = false }
  }, [id])
  const done = sample || phase === 'done'
  const found = useMemo(() => {
    if (!coach || !saved || !cards || !past) return null
    const solved = new Set(cards.map((c) => c.key))
    return new Map(rows.map((row) => {
      const key = masteryKey(row)
      const own = saved.get(key) ?? {}
      const spots = openingTrouble(row, coach.habits, games ?? [])
      const fixed = spots.filter((p) => solved.has(p.key))
      // Solved mistakes that are no longer among the worst ones still count.
      const all = new Set([...fixed.map((p) => p.key), ...cards.filter((c) => c.about && c.about.mistake.side === row.side && c.about.mistake.ply <= LINE_PLIES && inOpening(row.name, c.about.opening)).map((c) => c.key)])
      const wins = Math.max(own.wins ?? 0, winsWith(own, row, past))
      const sound = !spots.length && done && !coach.checking && gamesIn(row, games ?? []).length >= EARLY_SIGN
      const reached = { ...own, wins, fixed: own.fixed ?? (sound || (spots.length > 0 && fixed.length === spots.length) ? 1 : undefined) }
      return [key, { ...standing(reached, learnable(coach.history, row).map((b) => saved.get(masteryKey(b))), all.size), saved: own, spots: spots.length, solved: fixed.length, sound, wins }]
    }))
  }, [rows, coach, games, saved, cards, past, done])
  useEffect(() => {
    if (!found) return
    for (const [key, m] of found) {
      const fixed = m.spots > 0 && m.solved === m.spots
      if ((fixed && !m.saved.fixed) || m.wins > (m.saved.wins ?? 0)) saveReached(id, key, { fixed, wins: m.wins }).catch(console.error)
    }
  }, [found, id])
  return found
}

export const useOpenings = () => {
  const { coach } = usePlayer()
  return useMemo(() => openingStats(coach?.history ?? []), [coach])
}
