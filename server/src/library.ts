import type { Added, Song } from '@tabrega/shared/api'
import { importExtension, looksLike, MAX_FIELD_LENGTH, MAX_FILE_BYTES, songExtension } from '@tabrega/shared/formats'
import { searchText } from '@tabrega/shared/search'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { setImmediate as yieldToRequests } from 'node:timers/promises'
import { HttpError, type Context } from './context.ts'
import type { Conversion } from './convert.ts'
import { LIBRARY_ID } from './db.ts'
import { readMetadata, type Metadata } from './metadata.ts'
import { dropOrKeepMissing, getSong, getSongRow, type SongRow } from './songs.ts'
import { createWorkerCall } from './worker-call.ts'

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
  /** Files and folders that could not be opened. */
  unreadable: string[]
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

type Converter = (input: { ext: string; bytes: Uint8Array }) => Promise<Conversion | null>

const convertFile = createWorkerCall<{ ext: string; bytes: Uint8Array }, Conversion>({
  worker: new URL('./convert-worker.ts', import.meta.url),
  timeoutMs: 30_000,
})

const REFUSED = {
  unreadable: ['unreadable-file', 'This file could not be read. It may be damaged or in another format.'],
  'too-large': ['file-too-large', 'This file is too large once unpacked.'],
  failed: ['conversion-failed', 'This file could not be converted. It may be damaged, or too complex.'],
  'text-too-large': ['song-too-large', 'This song is larger than 10 MB once converted to alphaTex.'],
  changed: ['conversion-changed', 'This file could not be converted without changing its music, so it was not added.'],
} as const

const checkSize = (bytes: Uint8Array) => {
  if (bytes.length > MAX_FILE_BYTES) throw new HttpError(400, 'file-too-large', 'This file is larger than 10 MB.')
}

/** Adds a song, converting other formats to alphaTex. */
export async function importFile(ctx: Context, input: NewFile, converter: Converter = convertFile): Promise<Added> {
  if (songExtension(input.name) === '.atex') return { song: await addFile(ctx, input) }
  const ext = importExtension(input.name)
  if (!ext) throw new HttpError(400, 'unsupported-format', 'This file type is not supported. Use alphaTex, MusicXML or Guitar Pro.')
  checkSize(input.bytes)
  const result = (await converter({ ext, bytes: input.bytes })) ?? { failed: 'failed' as const }
  if ('failed' in result) {
    const [code, message] = REFUSED[result.failed]
    throw new HttpError(400, code, message)
  }
  const bytes = new TextEncoder().encode(result.text)
  if (bytes.length > MAX_FILE_BYTES) throw new HttpError(400, ...REFUSED['text-too-large'])
  const song = await addFile(ctx, { ...input, name: `${input.name.slice(0, -ext.length)}.atex`, bytes })
  return { song, converted: { lost: result.lost } }
}

/** Stores an alphaTex file exactly as it is. */
export async function addFile(ctx: Context, input: NewFile): Promise<Song> {
  checkSize(input.bytes)
  if (!looksLike('.atex', input.bytes)) throw new HttpError(400, ...REFUSED.unreadable)
  const meta = await readMetadata(input.bytes)

  return exclusively(ctx, async () => {
    const folder = fileNamePart(meta?.artist || input.extra?.artist || '') || 'Unknown artist'
    const name = fileNamePart(meta?.title || input.extra?.title || titleFromPath(input.name)) || 'Untitled'
    const path = await writeNew(ctx, folder, name, '.atex', input.bytes)
    const info = await stat(libraryPath(ctx, path))
    const file = { path, mtimeMs: info.mtimeMs, size: info.size }
    const hash = hashBytes(input.bytes)
    // Uploading a song whose file went missing repairs it, so its favorite and setlist places stay.
    const missing = ctx.db
      .prepare<[number, string, string, string], SongRow>(
        'SELECT * FROM songs WHERE source_id = ? AND missing = 1 AND (path = ? OR hash = ?) ORDER BY path = ? DESC LIMIT 1',
      )
      .get(LIBRARY_ID, path, hash, path)
    if (!missing) return getSong(ctx, insertSong(ctx, file, hash, meta ?? NO_METADATA, input.extra))
    updateSong(ctx, missing, file, hash, meta)
    if (input.extra) ctx.db.prepare('UPDATE songs SET url = ? WHERE id = ?').run(input.extra.url, missing.id)
    return getSong(ctx, missing.id)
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

/** Lists song files. A folder inside that cannot be opened is reported instead of stopping the search. */
export async function findFiles(root: string): Promise<{ files: FoundFile[]; unreadable: string[] }> {
  const files: FoundFile[] = []
  const unreadable: string[] = []

  async function visit(folder: string): Promise<void> {
    let entries
    try {
      entries = await readdir(join(root, folder), { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      if (!folder) throw error
      unreadable.push(folder)
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const path = folder ? `${folder}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        await visit(path)
      } else if (entry.isFile() && songExtension(entry.name)) {
        const info = await stat(join(root, path)).catch(() => null)
        if (info && info.size <= MAX_FILE_BYTES) files.push({ path, mtimeMs: info.mtimeMs, size: info.size })
      }
    }
  }
  await visit('')
  return { files, unreadable }
}

/** Saves what is known about a file whose content changed. Unreadable content keeps the old details. */
export function updateSong(ctx: Context, row: SongRow, file: FoundFile, hash: string, meta: Metadata | null): void {
  const next = meta
    ? {
        // A saved copy may owe its title and artist to the collection it came from.
        title: meta.title || (row.url ? row.title : titleFromPath(file.path)),
        artist: meta.artist || (row.url ? row.artist : ''),
        album: meta.album,
        copyright: meta.copyright,
      }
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
  const { files, unreadable } = await findFiles(root)
  const result: ScanResult = { added: 0, moved: 0, missing: 0, unreadable }
  const read = async (path: string) => {
    try {
      return await readFile(join(root, path))
    } catch {
      unreadable.push(path)
      return null
    }
  }
  let writes: (() => void)[] = []
  const flush = async () => {
    ctx.db.transaction((batch: typeof writes) => batch.forEach(write => write()))(writes)
    writes = []
    await yieldToRequests()
  }

  const unknown: FoundFile[] = []
  for (const file of files) {
    const row = rows.get(file.path)
    rows.delete(file.path)
    if (!row) {
      unknown.push(file)
    } else if (row.missing || row.mtime_ms !== file.mtimeMs || row.size !== file.size) {
      const bytes = await read(file.path)
      if (!bytes) continue
      const hash = hashBytes(bytes)
      const meta = hash === row.hash ? null : await readMetadata(bytes)
      writes.push(() => updateSong(ctx, row, file, hash, meta))
      if (writes.length >= BATCH) await flush()
    }
  }

  // Nothing is known about songs in a folder that could not be opened, so they stay as they are.
  for (const path of rows.keys()) if (unreadable.some(folder => path.startsWith(`${folder}/`))) rows.delete(path)

  // Whatever is left in rows has vanished, and may have moved to a path not seen before.
  const vanished = new Map([...rows.values()].map(row => [row.hash, row]))
  for (const file of unknown) {
    const bytes = await read(file.path)
    if (!bytes) continue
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
