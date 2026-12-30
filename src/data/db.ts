import Dexie, { type EntityTable } from 'dexie'
import type { Card } from 'ts-fsrs'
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
  card: Card
  /** Missing on cards saved before sets of 5 existed. */
  solved?: boolean
}

export const db = new Dexie('rematch') as Dexie & {
  players: EntityTable<SavedPlayer, 'key'>
  games: EntityTable<SavedGame, 'key'>
  details: EntityTable<SavedDetail, 'key'>
  cards: EntityTable<SavedCard, 'key'>
}

db.version(1).stores({
  players: 'key, openedAt',
  games: 'key, player',
  details: 'key',
  cards: 'key, player',
})

export const gameKey = (player: string, id: string) => `${player}|${id}`
