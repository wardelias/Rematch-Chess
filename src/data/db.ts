import Dexie, { type EntityTable } from 'dexie'
import type { Checks, CoachData } from '../core/habits.ts'
import type { PastGame } from '../core/history.ts'
import type { Coaching } from '../core/coach.ts'
import type { Roster } from '../core/bosses.ts'
import type { Mastery } from '../core/mastery.ts'
import type { Daily } from '../core/training.ts'
import type { GameDetail, GameSummary, Mistake, TimeClass } from '../core/types.ts'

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
  /** Missing on the oldest cards. */
  solved?: boolean
  /** When it was first solved. */
  at?: number
  /** What the position was about, so it can be shown when its game isn't loaded. Missing on older cards. */
  about?: About
  unclear?: boolean
}
/** Enough of a solved position to show it again. */
export interface About {
  mistake: Mistake
  opening: string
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
  /** The habits that plan is about, in order. */
  planOf?: string[]
  /** The latest set of today's 5, finished or not. */
  today?: Daily
  /** Days on which today's 5 was finished, and on which a boss was fought. */
  fives?: string[]
  fights?: string[]
}
/** What was reached in one opening, and the line learned for it. */
export interface SavedMastery extends Mastery {
  /** `player|w Caro-Kann Defense`, see lineKey. */
  key: string
  player: string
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
  mastery: EntityTable<SavedMastery, 'key'>
}

db.version(1).stores({
  players: 'key, openedAt',
  games: 'key, player',
  details: 'key',
  cards: 'key, player',
})

db.version(2).stores({ coach: 'key', past: 'key', runs: 'key', follow: 'key, player', play: 'player' })

db.version(3).stores({ words: 'player' })

db.version(4).stores({ mastery: 'key, player' })

export const gameKey = (player: string, id: string) => `${player}|${id}`
