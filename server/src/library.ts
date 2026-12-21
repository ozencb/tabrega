import type { Song } from '@tabrega/shared/api'
import { looksLike, MAX_FIELD_LENGTH, MAX_FILE_BYTES, songExtension } from '@tabrega/shared/formats'
import { searchText } from '@tabrega/shared/search'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { setImmediate as yieldToRequests } from 'node:timers/promises'
import { HttpError, type Context } from './context.ts'
import { LIBRARY_ID } from './db.ts'
import { readMetadata, type Metadata } from './metadata.ts'
import { dropOrKeepMissing, getSong, getSongRow, type SongRow } from './songs.ts'

const BATCH = 500
const NO_METADATA: Metadata = { title: '', artist: '', album: '', copyright: '' }

export interface NewFile {
  name: string
  bytes: Uint8Array
  /** What a linked collection says about the song, kept when a copy is saved. */
  extra?: { url: string; title: string; artist: string; tags: string[]; license: string }
}

export interface ScanResult {
  added: number
  moved: number
  missing: number
}

interface FoundFile {
  path: string
  mtimeMs: number
  size: number
}

const libraryDir = (ctx: Context) => join(ctx.config.dataDir, 'library')

export const hashBytes = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

export function libraryPath(ctx: Context, songPath: string): string {
  const root = libraryDir(ctx)
  const full = resolve(root, songPath)
  if (!full.startsWith(root + sep)) throw new Error(`${songPath} is outside the library`)
  return full
}

/** Changes to the library folder run one at a time, so a scan never sees a half-finished upload. */
const queues = new WeakMap<object, Promise<unknown>>()

export function exclusively<T>(ctx: Context, task: () => Promise<T>): Promise<T> {
  const result = (queues.get(ctx.db) ?? Promise.resolve()).then(task)
  queues.set(ctx.db, result.catch(() => {}))
  return result
}

function fileNamePart(value: string): string {
  let name = value.slice(0, MAX_FIELD_LENGTH).replace(/[/\\:*?"<>|\p{Cc}]/gu, '-').replace(/^[\s.]+|[\s.]+$/g, '')
  while (Buffer.byteLength(name) > 200) name = [...name].slice(0, -1).join('')
  return name.trimEnd()
}

export const titleFromPath = (path: string) => basename(path).slice(0, -(songExtension(path)?.length ?? 0))

async function writeNew(ctx: Context, folder: string, name: string, ext: string, bytes: Uint8Array): Promise<string> {
  await mkdir(join(libraryDir(ctx), folder), { recursive: true })
  for (let copy = 1; ; copy++) {
    const path = `${folder}/${name}${copy > 1 ? ` (${copy})` : ''}${ext}`
    try {
      await writeFile(libraryPath(ctx, path), bytes, { flag: 'wx' })
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

function insertSong(ctx: Context, file: FoundFile, hash: string, meta: Metadata, extra?: NewFile['extra']): number {
  const title = (meta.title || extra?.title || titleFromPath(file.path)).slice(0, MAX_FIELD_LENGTH)
  const artist = (meta.artist || extra?.artist || '').slice(0, MAX_FIELD_LENGTH)
  const tags = extra?.tags ?? []
  const { lastInsertRowid } = ctx.db
    .prepare(
      `INSERT INTO songs (source_id, path, title, artist, album, copyright, tags, license, hash, mtime_ms, size, url, search)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      LIBRARY_ID, file.path, title, artist, meta.album, meta.copyright, JSON.stringify(tags), extra?.license ?? '',
      hash, file.mtimeMs, file.size, extra?.url ?? null, searchText(title, artist, meta.album, ...tags),
    )
  return Number(lastInsertRowid)
}

export async function addFile(ctx: Context, input: NewFile): Promise<Song> {
  const ext = songExtension(input.name)
  if (!ext) throw new HttpError(400, 'unsupported-format', 'Only .atex and .musicxml files are supported.')
  if (input.bytes.length > MAX_FILE_BYTES) throw new HttpError(400, 'file-too-large', 'This file is larger than 10 MB.')
  const meta = await readMetadata(input.bytes)
  if (!looksLike(ext, input.bytes) || (!meta && ext !== '.atex')) {
    throw new HttpError(400, 'unreadable-file', 'This file could not be read. It may be damaged or in another format.')
  }

  return exclusively(ctx, async () => {
    const folder = fileNamePart(meta?.artist || input.extra?.artist || '') || 'Unknown artist'
    const name = fileNamePart(meta?.title || input.extra?.title || titleFromPath(input.name)) || 'Untitled'
    const path = await writeNew(ctx, folder, name, ext, input.bytes)
    const info = await stat(libraryPath(ctx, path))
    const file = { path, mtimeMs: info.mtimeMs, size: info.size }
    ctx.db.prepare('DELETE FROM songs WHERE source_id = ? AND path = ? AND missing = 1').run(LIBRARY_ID, path)
    return getSong(ctx, insertSong(ctx, file, hashBytes(input.bytes), meta ?? NO_METADATA, input.extra))
  })
}

export async function readSongFile(ctx: Context, row: SongRow): Promise<Uint8Array> {
  try {
    return await readFile(libraryPath(ctx, row.path))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    throw new HttpError(404, 'missing-file', `The file ${row.path} is no longer in the library folder. Put it back, or rescan the library.`)
  }
}

export async function deleteSong(ctx: Context, id: number): Promise<void> {
  await exclusively(ctx, async () => {
    const row = getSongRow(ctx, id)
    await rm(libraryPath(ctx, row.path), { force: true })
    ctx.db.prepare('DELETE FROM songs WHERE id = ?').run(id)
  })
}

export async function saveText(ctx: Context, id: number, input: { text: string; baseHash: string }): Promise<{ song: Song; hash: string }> {
  if (!getSong(ctx, id).editable) {
    throw new HttpError(400, 'not-editable', 'Only alphaTex songs in your library can be edited.')
  }
  const bytes = new TextEncoder().encode(input.text)
  if (bytes.length > MAX_FILE_BYTES) throw new HttpError(400, 'file-too-large', 'This song is larger than 10 MB.')
  const meta = await readMetadata(bytes)
  const hash = hashBytes(bytes)

  return exclusively(ctx, async () => {
    const row = getSongRow(ctx, id)
    if (hashBytes(await readSongFile(ctx, row)) !== input.baseHash) {
      throw new HttpError(409, 'changed-on-disk', 'This song changed on disk since you opened it.')
    }
    const target = libraryPath(ctx, row.path)
    const temporary = join(dirname(target), `.tabrega-${id}.tmp`)
    await writeFile(temporary, bytes)
    await rename(temporary, target)
    const info = await stat(target)
    updateSong(ctx, row, { path: row.path, mtimeMs: info.mtimeMs, size: info.size }, hash, meta)
    return { song: getSong(ctx, id), hash }
  })
}

export async function findFiles(root: string, folder = ''): Promise<FoundFile[]> {
  let entries
  try {
    entries = await readdir(join(root, folder), { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const found: FoundFile[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const path = folder ? `${folder}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      found.push(...(await findFiles(root, path)))
    } else if (entry.isFile() && songExtension(entry.name)) {
      const info = await stat(join(root, path)).catch(() => null)
      if (info && info.size <= MAX_FILE_BYTES) found.push({ path, mtimeMs: info.mtimeMs, size: info.size })
    }
  }
  return found
}

/** Saves what is known about a file whose content changed. Unreadable content keeps the old details. */
export function updateSong(ctx: Context, row: SongRow, file: FoundFile, hash: string, meta: Metadata | null): void {
  const next = meta
    ? { title: meta.title || titleFromPath(file.path), artist: meta.artist, album: meta.album, copyright: meta.copyright }
    : { title: row.title, artist: row.artist, album: row.album, copyright: row.copyright }
  ctx.db
    .prepare(
      `UPDATE songs SET path = ?, title = ?, artist = ?, album = ?, copyright = ?, hash = ?, mtime_ms = ?, size = ?, search = ?, missing = 0
       WHERE id = ?`,
    )
    .run(
      file.path, next.title, next.artist, next.album, next.copyright, hash, file.mtimeMs, file.size,
      searchText(next.title, next.artist, next.album, ...(JSON.parse(row.tags) as string[])), row.id,
    )
}

async function scan(ctx: Context): Promise<ScanResult> {
  const root = libraryDir(ctx)
  const rows = new Map(
    ctx.db.prepare<[number], SongRow>('SELECT * FROM songs WHERE source_id = ?').all(LIBRARY_ID).map(row => [row.path, row]),
  )
  const result: ScanResult = { added: 0, moved: 0, missing: 0 }
  let writes: (() => void)[] = []
  const flush = async () => {
    ctx.db.transaction((batch: typeof writes) => batch.forEach(write => write()))(writes)
    writes = []
    await yieldToRequests()
  }

  const unknown: FoundFile[] = []
  for (const file of await findFiles(root)) {
    const row = rows.get(file.path)
    rows.delete(file.path)
    if (!row) {
      unknown.push(file)
    } else if (row.missing || row.mtime_ms !== file.mtimeMs || row.size !== file.size) {
      const bytes = await readFile(join(root, file.path))
      const hash = hashBytes(bytes)
      const meta = hash === row.hash ? null : await readMetadata(bytes)
      writes.push(() => updateSong(ctx, row, file, hash, meta))
      if (writes.length >= BATCH) await flush()
    }
  }

  // Whatever is left in rows has vanished, and may have moved to a path not seen before.
  const vanished = new Map([...rows.values()].map(row => [row.hash, row]))
  for (const file of unknown) {
    const bytes = await readFile(join(root, file.path))
    const hash = hashBytes(bytes)
    const row = vanished.get(hash)
    if (row) {
      vanished.delete(hash)
      rows.delete(row.path)
      result.moved++
      writes.push(() => updateSong(ctx, row, file, hash, null))
    } else {
      const meta = (await readMetadata(bytes)) ?? NO_METADATA
      result.added++
      writes.push(() => void insertSong(ctx, file, hash, meta))
    }
    if (writes.length >= BATCH) await flush()
  }
  await flush()

  const newlyMissing = [...rows.values()].filter(row => !row.missing).map(row => row.id)
  dropOrKeepMissing(ctx, newlyMissing)
  result.missing = newlyMissing.length
  return result
}

interface Scans {
  running: Promise<ScanResult>
  next: Promise<ScanResult> | null
}

const scans = new WeakMap<object, Scans>()

export const isScanning = (ctx: Context): boolean => scans.has(ctx.db)

/** Requests made during a scan share one more scan after it, so none of them misses a recent change. */
export function scanLibrary(ctx: Context): Promise<ScanResult> {
  const current = scans.get(ctx.db)
  if (current) return (current.next ??= current.running.catch(() => {}).then(() => scanLibrary(ctx)))
  const running = exclusively(ctx, () => scan(ctx)).finally(() => scans.delete(ctx.db))
  scans.set(ctx.db, { running, next: null })
  return running
}
