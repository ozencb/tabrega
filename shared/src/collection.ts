import { z } from 'zod'
import { MAX_FIELD_LENGTH, songExtension } from './formats.ts'

export const COLLECTION_FORMAT = 'tabrega-collection'

const field = z.string().max(MAX_FIELD_LENGTH)

const songSchema = z.object({
  path: z.string().max(1000).refine(path => isSafePath(path) && songExtension(path) !== null),
  title: field.trim().min(1),
  artist: field.optional(),
  album: field.optional(),
  tags: z.array(field).max(50).optional(),
  license: field.optional(),
})

const indexSchema = z.object({
  format: z.literal(COLLECTION_FORMAT),
  version: z.number(),
  name: field.trim().min(1),
  songs: z.array(z.unknown()),
})

export type CollectionSong = z.infer<typeof songSchema>

export interface Collection {
  format: typeof COLLECTION_FORMAT
  version: 1
  name: string
  songs: CollectionSong[]
}

export class CollectionError extends Error {}

export function isSafePath(path: string): boolean {
  if (!path.isWellFormed() || /[\\\x00-\x1f]/.test(path) || /^[a-z][a-z\d+.-]*:/i.test(path)) return false
  return path.split('/').every(part => part !== '' && part !== '.' && part !== '..')
}

export function parseCollection(json: unknown): { collection: Collection; skipped: number } {
  const index = indexSchema.safeParse(json)
  if (!index.success) throw new CollectionError('This file is not a Tabrega collection.')
  const { format, version, name } = index.data
  if (version !== 1) {
    throw new CollectionError(`This collection uses version ${version}. This app can only read version 1.`)
  }

  const songs = new Map<string, CollectionSong>()
  for (const entry of index.data.songs) {
    const song = songSchema.safeParse(entry)
    if (song.success && !songs.has(song.data.path)) songs.set(song.data.path, song.data)
  }
  return {
    collection: { format, version, name, songs: [...songs.values()] },
    skipped: index.data.songs.length - songs.size,
  }
}
