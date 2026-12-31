import type { Added, Song, Source } from '@tabrega/shared/api'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { scanLibrary } from '../src/library.ts'
import { fixture, setup, text } from './helpers.ts'

const bourree = text('\\title "Bourrée"\n\\artist "J. S. Bach"\n0.1.4 |')

async function remote() {
  const files = new Map<string, Uint8Array>([
    ['/tabs/bach/bour%23ree%201.atex', bourree],
    ['/tabs/ode.atex', fixture('ode-to-joy.atex')],
    ['/lone.atex', fixture('ode-to-joy.atex')],
    ['/tabs/ode.musicxml', fixture('ode-to-joy.musicxml')],
  ])
  const setIndex = (songs: unknown[]) =>
    files.set('/tabs/collection.json', text(JSON.stringify({ format: 'tabrega-collection', version: 1, name: "Bob's tabs", songs })))
  const songs = [
    { path: 'bach/bour#ree 1.atex', title: 'Bourrée', artist: 'J. S. Bach', tags: ['classical'], license: 'CC0-1.0' },
    { path: 'ode.atex', title: 'Ode' },
  ]
  setIndex([...songs, { path: '../bad.atex', title: 'Bad' }])
  const server = createServer((req, res) => {
    const body = files.get(req.url ?? '')
    if (body) res.end(body)
    else res.writeHead(404).end()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const stop = () => {
    server.closeAllConnections()
    server.close()
  }
  onTestFinished(stop)
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, setIndex, songs, stop }
}

async function linked() {
  const env = setup({ allowPrivateSources: true })
  const site = await remote()
  const added = await env.call('POST', '/api/sources', { url: `${site.url}/tabs/collection.json` })
  expect(added.status).toBe(200)
  const { source, skipped } = (await added.json()) as { source: Source; skipped: number }
  const json = async <T>(path: string) => (await (await env.call('GET', path)).json()) as T
  const songs = (query = '') => json<Song[]>(`/api/songs${query}`)
  return { env, site, source, skipped, json, songs }
}

test('linking a collection lists its songs', async () => {
  const { source, skipped, songs } = await linked()
  expect(source).toMatchObject({ kind: 'collection', name: "Bob's tabs", songCount: 2, error: null })
  expect(skipped).toBe(1)
  expect(await songs()).toMatchObject([
    { title: 'Bourrée', artist: 'J. S. Bach', tags: ['classical'], license: 'CC0-1.0', linked: true, editable: false, sourceName: "Bob's tabs" },
    { title: 'Ode' },
  ])
  expect(await songs('?q=classical')).toHaveLength(1)
})

test('linked files are fetched as they are, odd names included', async () => {
  const { env, songs } = await linked()
  const [song] = await songs()
  const response = await env.call('GET', `/api/songs/${song!.id}/file`)
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bourree)
})

test('saving a copy keeps details and takes over favorite, setlist and practice state', async () => {
  const { env, songs, json } = await linked()
  const [song] = await songs()
  await env.call('PUT', `/api/songs/${song!.id}/favorite`, { favorite: true })
  env.ctx.db.exec(`INSERT INTO setlists VALUES (1, 'Set'); INSERT INTO setlist_songs VALUES (1, ${song!.id}, 0)`)
  const { song: copy } = (await (await env.call('POST', `/api/songs/${song!.id}/save`)).json()) as Added
  expect(copy).toMatchObject({ linked: false, editable: true, favorite: true, tags: ['classical'], license: 'CC0-1.0', path: 'J. S. Bach/Bourrée.atex' })
  expect(env.ctx.db.prepare('SELECT song_id FROM setlist_songs').pluck().all()).toEqual([copy.id])
  expect((await songs()).map(s => s.id)).not.toContain(song!.id)
  expect(await songs()).toHaveLength(2)
  expect((await songs(`?source=${song!.sourceId}`)).map(s => s.id)).toContain(song!.id)
  const again = await env.call('POST', `/api/songs/${song!.id}/save`)
  expect(((await again.json()) as Added).song.id).toBe(copy.id)
  await env.call('DELETE', `/api/songs/${copy.id}`)
  expect((await songs()).map(s => s.id)).toContain(song!.id)
  expect(await json<Source[]>('/api/sources')).toHaveLength(3)
})

test('an unreachable site marks its songs, but saved copies keep working', async () => {
  const { env, site, source, songs } = await linked()
  const [first, second] = await songs()
  const { song: copy } = (await (await env.call('POST', `/api/songs/${first!.id}/save`)).json()) as Added
  site.stop()
  const refreshed = (await (await env.call('POST', `/api/sources/${source.id}/refresh`)).json()) as { source: Source }
  expect(refreshed.source.error).toBeTruthy()
  expect(refreshed.source.songCount).toBe(2)
  expect((await songs()).find(s => s.id === second!.id)?.unavailable).toBe('source-unreachable')
  const file = await env.call('GET', `/api/songs/${second!.id}/file`)
  expect(file.status).toBe(502)
  expect(await file.json()).toMatchObject({ error: { code: 'source-unreachable' } })
  expect((await env.call('GET', `/api/songs/${copy.id}/file`)).status).toBe(200)
})

test('refresh picks up changes and keeps songs you care about', async () => {
  const { env, site, source, songs } = await linked()
  const [bach, ode] = await songs()
  await env.call('PUT', `/api/songs/${bach!.id}/favorite`, { favorite: true })
  site.setIndex([{ path: 'new.atex', title: 'New' }])
  await env.call('POST', `/api/sources/${source.id}/refresh`)
  const after = await songs()
  expect(after.map(s => [s.id === bach!.id, s.title, s.unavailable])).toEqual([[true, 'Bourrée', 'removed-from-source'], [false, 'New', null]])
  expect(after.map(s => s.id)).not.toContain(ode!.id)
  site.setIndex([{ ...site.songs[0], title: 'Renamed' }])
  await env.call('POST', `/api/sources/${source.id}/refresh`)
  expect(await songs()).toMatchObject([{ id: bach!.id, title: 'Renamed', favorite: true, unavailable: null }])
})

test('only stale sources are refreshed automatically', async () => {
  const { env, site, source, songs } = await linked()
  site.setIndex([{ path: 'new.atex', title: 'New' }])
  await env.call('POST', '/api/sources/refresh-stale')
  expect(await songs()).toHaveLength(2)
  env.ctx.db.prepare('UPDATE sources SET fetched_at = ? WHERE id = ?').run(new Date(Date.now() - 25 * 3600_000).toISOString(), source.id)
  await env.call('POST', '/api/sources/refresh-stale')
  expect((await songs()).map(s => s.title)).toEqual(['New'])
})

test('a single file can be linked and unlinked', async () => {
  const env = setup({ allowPrivateSources: true })
  const site = await remote()
  const add = () => env.call('POST', '/api/sources', { url: `${site.url}/lone.atex` })
  expect(await (await add()).json()).toMatchObject({ source: { kind: 'files', songCount: 1 } })
  expect(await (await add()).json()).toMatchObject({ source: { songCount: 1 } })
  const [song] = (await (await env.call('GET', '/api/songs')).json()) as Song[]
  expect(song).toMatchObject({ title: 'Ode to Joy', artist: 'Ludwig van Beethoven', sourceName: 'Linked files' })
  expect((await env.call('DELETE', `/api/songs/${song!.id}`)).status).toBe(200)
  expect(await (await env.call('GET', '/api/songs')).json()).toEqual([])
})

test('songs from a collection cannot be deleted one by one', async () => {
  const { env, songs } = await linked()
  const [song] = await songs()
  expect((await env.call('DELETE', `/api/songs/${song!.id}`)).status).toBe(400)
})

test('removing a source keeps saved copies, and built-in sources stay', async () => {
  const { env, source, songs } = await linked()
  const [song] = await songs()
  const { song: copy } = (await (await env.call('POST', `/api/songs/${song!.id}/save`)).json()) as Added
  expect((await env.call('DELETE', `/api/sources/${source.id}`)).status).toBe(200)
  expect((await songs()).map(s => s.id)).toEqual([copy.id])
  for (const id of [1, 2]) expect((await env.call('DELETE', `/api/sources/${id}`)).status).toBe(400)
})

test('failed links explain themselves and leave nothing behind', async () => {
  const env = setup({ allowPrivateSources: true })
  const site = await remote()
  const attempt = async (url: string) => {
    const response = await env.call('POST', '/api/sources', { url })
    return [response.status, ((await response.json()) as any).error.code]
  }
  expect(await attempt(`${site.url}/nope/collection.json`)).toEqual([422, 'no-collection'])
  expect(await attempt(`${site.url}/nope.atex`)).toEqual([502, 'source-unreachable'])
  expect(await attempt('nonsense')).toEqual([400, 'unsupported-link'])
  site.setIndex('x' as never)
  expect(await attempt(`${site.url}/tabs/collection.json`)).toEqual([422, 'bad-collection'])
  expect(((await (await env.call('GET', '/api/sources')).json()) as Source[]).map(s => s.id)).toEqual([1, 2])
})

test('private addresses are refused unless allowed', async () => {
  const env = setup()
  const site = await remote()
  const response = await env.call('POST', '/api/sources', { url: `${site.url}/tabs/collection.json` })
  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({ error: { code: 'private-address', message: expect.stringContaining('ALLOW_PRIVATE_SOURCES') } })
})

test('linking the same collection twice is reported', async () => {
  const { env, site } = await linked()
  const again = await env.call('POST', '/api/sources', { url: `${site.url}/tabs/collection.json` })
  expect(again.status).toBe(409)
})

test('a source that failed is tried again the next time, not a day later', async () => {
  const { env, site, source, songs } = await linked()
  const good = site.songs
  site.setIndex('x' as never)
  await env.call('POST', `/api/sources/${source.id}/refresh`)
  expect((await songs())[0]?.unavailable).toBe('source-unreachable')
  site.setIndex(good)
  await env.call('POST', '/api/sources/refresh-stale')
  expect((await songs())[0]?.unavailable).toBeNull()
})

test('saving a copy of a MusicXML song converts it', async () => {
  const { env, site, source, songs } = await linked()
  site.setIndex([{ path: 'ode.musicxml', title: 'Ode', tags: ['classical'], license: 'CC0-1.0' }])
  await env.call('POST', `/api/sources/${source.id}/refresh`)
  const [song] = await songs()
  expect(song!.path).toBe('ode.musicxml')
  await env.call('PUT', `/api/songs/${song!.id}/favorite`, { favorite: true })
  const saved = (await (await env.call('POST', `/api/songs/${song!.id}/save`)).json()) as Added
  expect(saved).toMatchObject({
    converted: { lost: [] },
    song: { path: 'Ludwig van Beethoven/Ode to Joy.atex', editable: true, favorite: true, tags: ['classical'], license: 'CC0-1.0' },
  })
})

test('an older MusicXML copy does not stand in for an editable one', async () => {
  const { env, site, source, songs } = await linked()
  site.setIndex([{ path: 'ode.musicxml', title: 'Ode' }])
  await env.call('POST', `/api/sources/${source.id}/refresh`)
  const [song] = await songs()
  mkdirSync(env.library, { recursive: true })
  writeFileSync(join(env.library, 'old.musicxml'), fixture('ode-to-joy.musicxml'))
  await scanLibrary(env.ctx)
  env.ctx.db.prepare(`UPDATE songs SET url = ? WHERE path = 'old.musicxml'`).run(`${site.url}/tabs/ode.musicxml`)
  const save = async () => ((await (await env.call('POST', `/api/songs/${song!.id}/save`)).json()) as Added).song
  const copy = await save()
  expect(copy.editable).toBe(true)
  expect((await save()).id).toBe(copy.id)
})
