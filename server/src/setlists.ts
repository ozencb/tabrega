import type { Setlist } from '@tabrega/shared/api'
import { HttpError, type Context } from './context.ts'

export function listSetlists(ctx: Context): Setlist[] {
  const lists = ctx.db.prepare<[], { id: number; name: string }>('SELECT id, name FROM setlists ORDER BY name COLLATE NOCASE, id').all()
  const songs = ctx.db.prepare<[number], number>('SELECT song_id FROM setlist_songs WHERE setlist_id = ? ORDER BY position').pluck()
  return lists.map(list => ({ ...list, songIds: songs.all(list.id) }))
}

function getSetlist(ctx: Context, id: number): Setlist {
  const list = listSetlists(ctx).find(item => item.id === id)
  if (!list) throw new HttpError(404, 'no-such-setlist', 'This setlist no longer exists.')
  return list
}

export function createSetlist(ctx: Context, name: string): Setlist {
  const { lastInsertRowid } = ctx.db.prepare('INSERT INTO setlists (name) VALUES (?)').run(name)
  return getSetlist(ctx, Number(lastInsertRowid))
}

export function updateSetlist(ctx: Context, id: number, change: { name?: string | undefined; songIds?: number[] | undefined }): Setlist {
  getSetlist(ctx, id)
  ctx.db.transaction(() => {
    if (change.name) ctx.db.prepare('UPDATE setlists SET name = ? WHERE id = ?').run(change.name, id)
    if (!change.songIds) return
    const exists = ctx.db.prepare('SELECT 1 FROM songs WHERE id = ?')
    if (!change.songIds.every(songId => exists.get(songId))) {
      throw new HttpError(400, 'no-such-song', 'One of these songs no longer exists. Reload the page and try again.')
    }
    ctx.db.prepare('DELETE FROM setlist_songs WHERE setlist_id = ?').run(id)
    const insert = ctx.db.prepare('INSERT INTO setlist_songs (setlist_id, song_id, position) VALUES (?, ?, ?)')
    change.songIds.forEach((songId, position) => insert.run(id, songId, position))
  })()
  return getSetlist(ctx, id)
}

export function deleteSetlist(ctx: Context, id: number): void {
  getSetlist(ctx, id)
  ctx.db.prepare('DELETE FROM setlists WHERE id = ?').run(id)
}
