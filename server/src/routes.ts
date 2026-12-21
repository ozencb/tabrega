import { playerStateSchema } from '@tabrega/shared/api'
import { Hono, type Context as RequestContext } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { HttpError, type Context } from './context.ts'
import { LIBRARY_ID } from './db.ts'
import { addFile, deleteSong, hashBytes, scanLibrary } from './library.ts'
import { getPlayerState, getSong, getSongRow, lastPlayed, listSongs, setFavorite, setPlayerState } from './songs.ts'
import { addSource, listSources, readSong, refreshSource, refreshStale, removeSource, saveCopy, unlinkSong } from './sources.ts'

const MAX_REQUEST_BYTES = 110 * 1024 * 1024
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
        results.push({ name: file.name, song: await addFile(ctx, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }) })
      } catch (error) {
        if (!(error instanceof HttpError)) throw error
        results.push({ name: file.name, error: { code: error.code, message: error.message } })
      }
    }
    return c.json({ results })
  })

  api.get(songId, c => c.json({ song: getSong(ctx, idOf(c)), state: getPlayerState(ctx, idOf(c)) }))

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

  api.post(`${songId}/save`, async c => c.json(await saveCopy(ctx, idOf(c))))

  api.get('/sources', c => c.json(listSources(ctx)))
  api.post('/sources', async c => c.json(await addSource(ctx, (await bodyOf(c, z.object({ url: z.string().max(4000) }))).url)))
  api.post('/sources/refresh-stale', async c => c.json(await refreshStale(ctx)))
  api.post('/sources/:id{[0-9]+}/refresh', async c => c.json(await refreshSource(ctx, idOf(c))))
  api.delete('/sources/:id{[0-9]+}', c => {
    removeSource(ctx, idOf(c))
    return c.json({ ok: true })
  })

  api.get('/last-played', c => c.json(lastPlayed(ctx)))
  api.post('/library/rescan', async c => c.json(await scanLibrary(ctx)))

  return api
}
