import type { PlayerState, Song } from '@tabrega/shared/api'
import { searchTerms } from '@tabrega/shared/search'
import { HttpError, type Context } from './context.ts'
import { LIBRARY_ID } from './db.ts'

export interface SongRow {
  id: number
  source_id: number
  path: string
  title: string
  artist: string
  album: string
  copyright: string
  tags: string
  license: string
  hash: string | null
  mtime_ms: number | null
  size: number | null
  url: string | null
  missing: number
}

interface ListRow extends SongRow {
  source_name: string
  source_error: string | null
  favorite: number
}

const SELECT = `
  SELECT songs.*, sources.name AS source_name, sources.error AS source_error,
    EXISTS (SELECT 1 FROM favorites WHERE song_id = songs.id) AS favorite
  FROM songs JOIN sources ON sources.id = songs.source_id`

function toSong(row: ListRow): Song {
  const linked = row.source_id !== LIBRARY_ID
  const unavailable = row.missing ? (linked ? 'removed-from-source' : 'missing-file') : row.source_error ? 'source-unreachable' : null
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceName: row.source_name,
    linked,
    path: row.path,
    title: row.title,
    artist: row.artist,
    album: row.album,
    copyright: row.copyright,
    tags: JSON.parse(row.tags),
    license: row.license,
    favorite: row.favorite === 1,
    editable: !linked && row.path.toLowerCase().endsWith('.atex'),
    unavailable,
  }
}

export function listSongs(ctx: Context, filter: { q?: string; source?: number } = {}): Song[] {
  const where: string[] = []
  const params: (string | number)[] = []
  if (filter.source !== undefined) {
    where.push('songs.source_id = ?')
    params.push(filter.source)
  } else {
    where.push(`NOT (songs.source_id <> ${LIBRARY_ID} AND EXISTS (
      SELECT 1 FROM songs AS copy WHERE copy.url = songs.url AND copy.source_id = ${LIBRARY_ID} AND copy.missing = 0))`)
  }
  for (const term of searchTerms(filter.q ?? '')) {
    where.push('instr(songs.search, ?) > 0')
    params.push(term)
  }
  // songs.search starts with the title, so it also gives an accent-insensitive title order.
  const sql = `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY songs.search, songs.id`
  return ctx.db.prepare<typeof params, ListRow>(sql).all(...params).map(toSong)
}

export function getSong(ctx: Context, id: number): Song {
  const row = ctx.db.prepare<[number], ListRow>(`${SELECT} WHERE songs.id = ?`).get(id)
  if (!row) throw new HttpError(404, 'no-such-song', 'This song no longer exists.')
  return toSong(row)
}

export function getSongRow(ctx: Context, id: number): SongRow {
  const row = ctx.db.prepare<[number], SongRow>('SELECT * FROM songs WHERE id = ?').get(id)
  if (!row) throw new HttpError(404, 'no-such-song', 'This song no longer exists.')
  return row
}

export function setFavorite(ctx: Context, id: number, favorite: boolean): Song {
  getSongRow(ctx, id)
  ctx.db.prepare(favorite ? 'INSERT OR IGNORE INTO favorites (song_id) VALUES (?)' : 'DELETE FROM favorites WHERE song_id = ?').run(id)
  return getSong(ctx, id)
}

export function getPlayerState(ctx: Context, id: number): PlayerState | null {
  const row = ctx.db.prepare<[number], { state: string }>('SELECT state FROM player_state WHERE song_id = ?').get(id)
  return row ? JSON.parse(row.state) : null
}

export function setPlayerState(ctx: Context, id: number, state: PlayerState): void {
  getSongRow(ctx, id)
  ctx.db
    .prepare(
      `INSERT INTO player_state (song_id, state, opened_at) VALUES (?, ?, ?)
       ON CONFLICT (song_id) DO UPDATE SET state = excluded.state, opened_at = excluded.opened_at`,
    )
    .run(id, JSON.stringify(state), new Date().toISOString())
}

export function lastPlayed(ctx: Context): { song: Song; state: PlayerState } | null {
  const row = ctx.db
    .prepare<[], { song_id: number; state: string }>(
      `SELECT song_id, state FROM player_state JOIN songs ON songs.id = song_id
       WHERE songs.missing = 0 ORDER BY opened_at DESC LIMIT 1`,
    )
    .get()
  return row ? { song: getSong(ctx, row.song_id), state: JSON.parse(row.state) } : null
}

/**
 * Songs that left their source stay listed only while something would be lost with them:
 * a favorite, a setlist place, practice settings, or where a saved copy came from.
 */
export function dropOrKeepMissing(ctx: Context, ids: number[]): number {
  const drop = ctx.db.prepare(
    `DELETE FROM songs WHERE id = ?
       AND NOT (source_id = ${LIBRARY_ID} AND url IS NOT NULL)
       AND id NOT IN (SELECT song_id FROM favorites)
       AND id NOT IN (SELECT song_id FROM player_state)
       AND id NOT IN (SELECT song_id FROM setlist_songs)`,
  )
  const keep = ctx.db.prepare('UPDATE songs SET missing = 1 WHERE id = ?')
  ctx.db.transaction(() => {
    for (const id of ids) if (drop.run(id).changes === 0) keep.run(id)
  })()
  return ids.length
}
