import { z } from 'zod'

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

const barIndex = z.number().int().min(0)

export const playerStateSchema = z.object({
  speed: z.number().min(25).max(150),
  loop: z
    .object({ startBar: barIndex, endBar: barIndex })
    .refine(loop => loop.endBar >= loop.startBar)
    .nullable(),
  tracks: z.array(z.object({ mute: z.boolean(), solo: z.boolean(), volume: z.number().min(0).max(100) })).max(200),
  shownTrack: z.number().int().min(0),
  staff: z.enum(['tab', 'notes', 'both']),
  click: z.boolean(),
  countIn: z.boolean(),
})

export type PlayerState = z.infer<typeof playerStateSchema>

export const DEFAULT_PLAYER_STATE: PlayerState = {
  speed: 100,
  loop: null,
  tracks: [],
  shownTrack: 0,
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
