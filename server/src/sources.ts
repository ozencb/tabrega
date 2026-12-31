import type { Added, Source } from '@tabrega/shared/api'
import { CollectionError, parseCollection, type Collection } from '@tabrega/shared/collection'
import { MAX_FILE_BYTES, MAX_INDEX_BYTES } from '@tabrega/shared/formats'
import { searchText } from '@tabrega/shared/search'
import { HttpError, type Context } from './context.ts'
import { LIBRARY_ID, LINKED_FILES_ID } from './db.ts'
import { importFile, readSongFile } from './library.ts'
import { fileNameOf, resolveLink, songUrl } from './links.ts'
import { readMetadata } from './metadata.ts'
import { safeFetch, SafeFetchError } from './safe-fetch.ts'
import { dropOrKeepMissing, getSong, getSongRow, type SongRow } from './songs.ts'

const STALE_AFTER_MS = 24 * 3600_000

interface SourceRow {
  id: number
  kind: Source['kind']
  name: string
  url: string | null
  fetched_at: string | null
  error: string | null
  song_count: number
}

const SELECT = `SELECT *, (SELECT count(*) FROM songs WHERE source_id = sources.id AND missing = 0) AS song_count FROM sources`

const toSource = (row: SourceRow): Source => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  url: row.url,
  fetchedAt: row.fetched_at,
  error: row.error,
  songCount: row.song_count,
})

export const listSources = (ctx: Context): Source[] =>
  ctx.db.prepare<[], SourceRow>(`${SELECT} ORDER BY min(id, 3), name COLLATE NOCASE`).all().map(toSource)

function getSource(ctx: Context, id: number): Source {
  const row = ctx.db.prepare<[number], SourceRow>(`${SELECT} WHERE id = ?`).get(id)
  if (!row) throw new HttpError(404, 'no-such-source', 'This source no longer exists.')
  return toSource(row)
}

function fetchProblem(error: unknown, url: string): unknown {
  if (!(error instanceof SafeFetchError)) return error
  const { host } = new URL(url)
  if (error.code === 'private-address') {
    return new HttpError(
      400,
      'private-address',
      `${host} is on a private network, which is blocked by default. To allow it, start Tabrega with ALLOW_PRIVATE_SOURCES=true.`,
    )
  }
  const reason: Record<Exclude<SafeFetchError['code'], 'private-address'>, string> = {
    'bad-url': 'it redirected to an address that is not supported',
    'too-large': 'the file is too large',
    timeout: 'it took too long to answer',
    'http-status': `it answered with error ${error.status}`,
    'too-many-redirects': 'it redirected too many times',
    network: 'it could not be reached',
  }
  return new HttpError(502, 'source-unreachable', `Could not get this from ${host}: ${reason[error.code]}. Try again later.`)
}

async function download(ctx: Context, url: string, maxBytes: number): Promise<Uint8Array> {
  try {
    return await safeFetch(url, { maxBytes, allowPrivate: ctx.config.allowPrivateSources })
  } catch (error) {
    throw fetchProblem(error, url)
  }
}

async function downloadCollection(ctx: Context, url: string): Promise<{ collection: Collection; skipped: number }> {
  let bytes: Uint8Array
  try {
    bytes = await safeFetch(url, { maxBytes: MAX_INDEX_BYTES, allowPrivate: ctx.config.allowPrivateSources })
  } catch (error) {
    if (error instanceof SafeFetchError && error.status === 404) {
      throw new HttpError(
        422,
        'no-collection',
        url.startsWith('https://raw.githubusercontent.com/')
          ? "This repository has no collection.json. Its owner can create one with Tabrega's make-index script."
          : 'There is no collection at this address.',
      )
    }
    throw fetchProblem(error, url)
  }
  try {
    return parseCollection(JSON.parse(new TextDecoder().decode(bytes)))
  } catch (error) {
    const message = error instanceof CollectionError ? error.message : 'This file is not a Tabrega collection.'
    throw new HttpError(422, 'bad-collection', message)
  }
}

function storeCollection(ctx: Context, sourceId: number, indexUrl: string, collection: Collection): void {
  const upsert = ctx.db.prepare(
    `INSERT INTO songs (source_id, path, title, artist, album, tags, license, url, search)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source_id, path) DO UPDATE SET title = excluded.title, artist = excluded.artist, album = excluded.album,
       tags = excluded.tags, license = excluded.license, url = excluded.url, search = excluded.search, missing = 0`,
  )
  ctx.db.transaction(() => {
    const paths = new Set(collection.songs.map(song => song.path))
    const gone = ctx.db
      .prepare<[number], { id: number; path: string }>('SELECT id, path FROM songs WHERE source_id = ? AND missing = 0')
      .all(sourceId)
      .filter(row => !paths.has(row.path))
    dropOrKeepMissing(ctx, gone.map(row => row.id))
    for (const { path, title, artist = '', album = '', tags = [], license = '' } of collection.songs) {
      upsert.run(sourceId, path, title, artist, album, JSON.stringify(tags), license, songUrl(indexUrl, path), searchText(title, artist, album, ...tags))
    }
    ctx.db
      .prepare('UPDATE sources SET name = ?, fetched_at = ?, error = NULL WHERE id = ?')
      .run(collection.name, new Date().toISOString(), sourceId)
  })()
}

async function linkFile(ctx: Context, url: string): Promise<void> {
  const meta = await readMetadata(await download(ctx, url, MAX_FILE_BYTES))
  const title = meta?.title || fileNameOf(url).replace(/\.\w+$/, '')
  ctx.db
    .prepare(
      `INSERT INTO songs (source_id, path, title, artist, album, copyright, url, search) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (source_id, path) DO UPDATE SET title = excluded.title, artist = excluded.artist, album = excluded.album,
         copyright = excluded.copyright, search = excluded.search`,
    )
    .run(
      LINKED_FILES_ID, url, title, meta?.artist ?? '', meta?.album ?? '', meta?.copyright ?? '', url,
      searchText(title, meta?.artist ?? '', meta?.album ?? ''),
    )
}

export async function addSource(ctx: Context, input: string): Promise<{ source: Source; skipped: number }> {
  const link = resolveLink(input)
  if (link.kind === 'file') {
    await linkFile(ctx, link.url)
    return { source: getSource(ctx, LINKED_FILES_ID), skipped: 0 }
  }
  const { collection, skipped } = await downloadCollection(ctx, link.url)
  const id = ctx.db.transaction(() => {
    const { changes, lastInsertRowid } = ctx.db
      .prepare(`INSERT OR IGNORE INTO sources (kind, name, url) VALUES ('collection', ?, ?)`)
      .run(collection.name, link.url)
    if (changes === 0) throw new HttpError(409, 'already-linked', 'This collection is already linked.')
    storeCollection(ctx, Number(lastInsertRowid), link.url, collection)
    return Number(lastInsertRowid)
  })()
  return { source: getSource(ctx, id), skipped }
}

export async function refreshSource(ctx: Context, id: number): Promise<{ source: Source; skipped: number }> {
  const { url } = getSource(ctx, id)
  if (!url) throw new HttpError(400, 'not-refreshable', 'Only linked collections can be refreshed.')
  let skipped = 0
  try {
    const result = await downloadCollection(ctx, url)
    skipped = result.skipped
    getSource(ctx, id) // It may have been removed while downloading.
    storeCollection(ctx, id, url, result.collection)
  } catch (error) {
    if (!(error instanceof HttpError) || error.code === 'no-such-source') throw error
    ctx.db.prepare('UPDATE sources SET error = ? WHERE id = ?').run(error.message, id)
  }
  return { source: getSource(ctx, id), skipped }
}

export async function refreshStale(ctx: Context): Promise<{ refreshed: number }> {
  const before = new Date(Date.now() - STALE_AFTER_MS).toISOString()
  const ids = ctx.db.prepare<[string], number>("SELECT id FROM sources WHERE kind = 'collection' AND (fetched_at < ? OR error IS NOT NULL)").pluck().all(before)
  await Promise.allSettled(ids.map(id => refreshSource(ctx, id)))
  return { refreshed: ids.length }
}

export function removeSource(ctx: Context, id: number): void {
  if (getSource(ctx, id).kind !== 'collection') throw new HttpError(400, 'built-in-source', 'This source is built in and cannot be removed.')
  ctx.db.prepare('DELETE FROM sources WHERE id = ?').run(id)
}

export function unlinkSong(ctx: Context, row: SongRow): void {
  if (row.source_id !== LINKED_FILES_ID && !row.missing) {
    throw new HttpError(400, 'part-of-collection', 'This song belongs to a linked collection. Remove the whole collection instead.')
  }
  ctx.db.prepare('DELETE FROM songs WHERE id = ?').run(row.id)
}

export const readSong = (ctx: Context, row: SongRow): Promise<Uint8Array> =>
  row.source_id === LIBRARY_ID ? readSongFile(ctx, row) : download(ctx, row.url!, MAX_FILE_BYTES)

function moveBelongings(ctx: Context, from: number, to: number): void {
  ctx.db.transaction(() => {
    for (const table of ['favorites', 'player_state', 'setlist_songs']) {
      ctx.db.prepare(`UPDATE OR REPLACE ${table} SET song_id = ? WHERE song_id = ?`).run(to, from)
    }
  })()
}

const saving = new Map<string, Promise<Added>>()

export function saveCopy(ctx: Context, id: number): Promise<Added> {
  const row = getSongRow(ctx, id)
  if (row.source_id === LIBRARY_ID || !row.url) return Promise.resolve({ song: getSong(ctx, id) })
  const url = row.url
  const running = saving.get(url)
  if (running) return running

  const save = async () => {
    const existing = ctx.db
      .prepare<[number, string], number>(`SELECT id FROM songs WHERE source_id = ? AND url = ? AND missing = 0 AND path LIKE '%.atex'`)
      .pluck()
      .get(LIBRARY_ID, url)
    const added: Added = existing
      ? { song: getSong(ctx, existing) }
      : await importFile(ctx, {
          name: fileNameOf(url),
          bytes: await readSong(ctx, row),
          extra: { url, title: row.title, artist: row.artist, tags: JSON.parse(row.tags), license: row.license },
        })
    moveBelongings(ctx, id, added.song.id)
    return { ...added, song: getSong(ctx, added.song.id) }
  }
  const result = save().finally(() => saving.delete(url))
  saving.set(url, result)
  return result
}
