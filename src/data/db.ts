import Dexie, { type EntityTable } from 'dexie'
import type { Checks, CoachData } from '../core/habits.ts'
import type { PastGame } from '../core/history.ts'
import type { Coaching } from '../core/coach.ts'
import type { Roster } from '../core/bosses.ts'
import type { GameDetail, GameSummary, TimeClass } from '../core/types.ts'

/** Everything is stored on this device only. Keys include the player, so profiles never mix. */
export interface SavedPlayer {
  key: string
  name: string
  timeClass: TimeClass
  openedAt: number
}
export interface SavedGame {
  key: string
  player: string
  summary: GameSummary
}
export interface SavedDetail {
  key: string
  detail: GameDetail
}
export interface SavedCard {
  /** `player|position` */
  key: string
  player: string
  due: number
  /** Missing on cards saved before the 1, 3, 7, 21 day ladder. */
  step?: number
  /** Missing on the oldest cards. */
  solved?: boolean
  unclear?: boolean
}
export interface SavedCoach {
  /** See coachKey in analyzer.ts. */
  key: string
  data: CoachData
  checks: Checks
}
/** A year of games with their first moves, so a visit only has to fetch what's new. */
export interface SavedPast {
  key: string
  games: PastGame[]
}
/** Every game up to `upTo` is analysed. */
export interface SavedRun {
  key: string
  upTo: number
}
/** When the player started working on a habit. */
export interface SavedFollow {
  /** `player|habit id` */
  key: string
  player: string
  since: number
}
/** Everything about playing on this device, in one row per player. */
export interface SavedPlay {
  player: string
  roster?: Roster
  /** Broken habits that have had their moment. */
  cheered?: string[]
  xp?: number
  /** Days with training, as `2026-12-30`. */
  days?: string[]
  bestCombo?: number
  /** All stars earned so far. */
  stars?: number
  /** The day the current week plan began. */
  planFrom?: string
}
/** Coaching words from the server. */
export interface SavedWords {
  player: string
  /** When the words arrived. Older rows without words hold the time of a try that brought nothing. */
  asked: number
  /** When the server last said no. */
  failed?: number
  coaching: Coaching | null
}

export const db = new Dexie('rematch') as Dexie & {
  players: EntityTable<SavedPlayer, 'key'>
  games: EntityTable<SavedGame, 'key'>
  details: EntityTable<SavedDetail, 'key'>
  cards: EntityTable<SavedCard, 'key'>
  coach: EntityTable<SavedCoach, 'key'>
  past: EntityTable<SavedPast, 'key'>
  runs: EntityTable<SavedRun, 'key'>
  follow: EntityTable<SavedFollow, 'key'>
  play: EntityTable<SavedPlay, 'player'>
  words: EntityTable<SavedWords, 'player'>
}

db.version(1).stores({
  players: 'key, openedAt',
  games: 'key, player',
  details: 'key',
  cards: 'key, player',
})

db.version(2).stores({ coach: 'key', past: 'key', runs: 'key', follow: 'key, player', play: 'player' })

db.version(3).stores({ words: 'player' })

export const gameKey = (player: string, id: string) => `${player}|${id}`
