import type { PlayerState } from './player-state.ts'

export type { PlayerState }

export type Unavailable = 'missing-file' | 'removed-from-source' | 'source-unreachable'

export interface Song {
  id: number
  sourceId: number
  sourceName: string
  linked: boolean
  path: string
  title: string
  artist: string
  album: string
  copyright: string
  tags: string[]
  license: string
  favorite: boolean
  editable: boolean
  unavailable: Unavailable | null
}

export interface Added {
  song: Song
  /** Set when the file was converted to alphaTex. */
  converted?: { lost: string[] }
}

export const DEFAULT_PLAYER_STATE: PlayerState = {
  speed: 100,
  loop: null,
  tracks: [],
  shownTracks: [0],
  staff: 'both',
  click: false,
  countIn: false,
}

export interface Source {
  id: number
  kind: 'library' | 'files' | 'collection'
  name: string
  url: string | null
  fetchedAt: string | null
  error: string | null
  songCount: number
}

export interface Setlist {
  id: number
  name: string
  songIds: number[]
}

export interface ApiError {
  error: { code: string; message: string }
}
