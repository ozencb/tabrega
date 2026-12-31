import { playerStateSchema } from '@tabrega/shared/player-state'
import { Hono, type Context as RequestContext } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { HttpError, type Context } from './context.ts'
import { LIBRARY_ID } from './db.ts'
import { addFile, deleteSong, hashBytes, importFile, isScanning, saveText, scanLibrary } from './library.ts'
import { blankSong } from './new-song.ts'
import { createSetlist, deleteSetlist, listSetlists, updateSetlist } from './setlists.ts'
import { getPlayerState, getSong, getSongRow, lastPlayed, listSongs, setFavorite, setPlayerState } from './songs.ts'
import { addSource, listSources, readSong, refreshSource, refreshStale, removeSource, saveCopy, unlinkSong } from './sources.ts'

const MAX_REQUEST_BYTES = 110 * 1024 * 1024
const name = z.string().trim().min(1).max(200)
const newSong = z.object({ title: name, artist: z.string().trim().max(200) })
const textChange = z.object({ text: z.string(), baseHash: z.string() })
const setlistChange = z.object({ name: name.optional(), songIds: z.array(z.number().int()).max(5000).optional() })
const songId = '/songs/:id{[0-9]+}'
const idOf = (c: RequestContext) => Number(c.req.param('id'))

async function bodyOf<T>(c: RequestContext, schema: z.ZodType<T>): Promise<T> {
  const json: unknown = await c.req.json().catch(() => undefined)
  const result = schema.safeParse(json)
  if (!result.success) throw new HttpError(400, 'bad-request', 'The request was not understood.')
  return result.data
}

const tooLarge = () => {
  throw new HttpError(413, 'request-too-large', 'That is too much to upload at once. Upload fewer files.')
}

export function apiRoutes(ctx: Context): Hono {
  const api = new Hono()
  api.use(bodyLimit({ maxSize: MAX_REQUEST_BYTES, onError: tooLarge }))

  api.get('/songs', c => {
    const source = c.req.query('source')
    return c.json(listSongs(ctx, { q: c.req.query('q'), ...(source ? { source: Number(source) } : {}) }))
  })

  api.post('/songs', async c => {
    const form = await c.req.parseBody({ all: true })
    const files = [form.files ?? []].flat().filter(file => file instanceof File)
    const results = []
    for (const file of files) {
      try {
        results.push({ name: file.name, ...(await importFile(ctx, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })) })
      } catch (error) {
        if (!(error instanceof HttpError)) throw error
        results.push({ name: file.name, error: { code: error.code, message: error.message } })
      }
    }
    return c.json({ results })
  })

  api.post('/songs/new', async c => {
    const { title, artist } = await bodyOf(c, newSong)
    return c.json(await addFile(ctx, { name: 'new.atex', bytes: new TextEncoder().encode(blankSong(title, artist)) }))
  })

  api.get(songId, c => c.json({ song: getSong(ctx, idOf(c)), state: ctx.config.demo ? null : getPlayerState(ctx, idOf(c)) }))

  api.delete(songId, async c => {
    const row = getSongRow(ctx, idOf(c))
    if (row.source_id === LIBRARY_ID) await deleteSong(ctx, row.id)
    else unlinkSong(ctx, row)
    return c.json({ ok: true })
  })

  api.get(`${songId}/file`, async c => {
    const row = getSongRow(ctx, idOf(c))
    const bytes = await readSong(ctx, row)
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(row.path.split('/').at(-1) ?? 'song')}`,
      'Cache-Control': 'no-store',
      ETag: `"${hashBytes(bytes)}"`,
    })
  })

  api.put(`${songId}/favorite`, async c => {
    const { favorite } = await bodyOf(c, z.object({ favorite: z.boolean() }))
    return c.json(setFavorite(ctx, idOf(c), favorite))
  })

  api.put(`${songId}/player-state`, async c => {
    setPlayerState(ctx, idOf(c), await bodyOf(c, playerStateSchema))
    return c.json({ ok: true })
  })

  api.put(`${songId}/source`, async c => c.json(await saveText(ctx, idOf(c), await bodyOf(c, textChange))))
  api.post(`${songId}/save`, async c => c.json(await saveCopy(ctx, idOf(c))))

  api.get('/sources', c => c.json(listSources(ctx)))
  api.post('/sources', async c => c.json(await addSource(ctx, (await bodyOf(c, z.object({ url: z.string().max(4000) }))).url)))
  api.post('/sources/refresh-stale', async c => c.json(await refreshStale(ctx)))
  api.post('/sources/:id{[0-9]+}/refresh', async c => c.json(await refreshSource(ctx, idOf(c))))
  api.delete('/sources/:id{[0-9]+}', c => {
    removeSource(ctx, idOf(c))
    return c.json({ ok: true })
  })

  api.get('/setlists', c => c.json(listSetlists(ctx)))
  api.post('/setlists', async c => c.json(createSetlist(ctx, (await bodyOf(c, z.object({ name }))).name)))
  api.put('/setlists/:id{[0-9]+}', async c => c.json(updateSetlist(ctx, idOf(c), await bodyOf(c, setlistChange))))
  api.delete('/setlists/:id{[0-9]+}', c => {
    deleteSetlist(ctx, idOf(c))
    return c.json({ ok: true })
  })

  api.get('/last-played', c => c.json(ctx.config.demo ? null : lastPlayed(ctx)))
  api.get('/status', c => c.json({ scanning: isScanning(ctx) }))
  api.post('/library/rescan', async c => c.json(await scanLibrary(ctx)))

  return api
}
