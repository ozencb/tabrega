import { chmodSync, mkdirSync, readFileSync, renameSync, symlinkSync, unlinkSync, utimesSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { addFile, scanLibrary } from '../src/library.ts'
import { listSongs } from '../src/songs.ts'
import { fixture, setup, text } from './helpers.ts'

type Env = ReturnType<typeof setup>

function put(env: Env, path: string, bytes: Uint8Array) {
  mkdirSync(join(env.library, path, '..'), { recursive: true })
  writeFileSync(join(env.library, path), bytes)
}

async function upload(env: Env, ...files: [string, Uint8Array][]) {
  const form = new FormData()
  for (const [name, bytes] of files) form.append('files', new File([bytes as Uint8Array<ArrayBuffer>], name))
  const response = await env.call('POST', '/api/songs', form)
  expect(response.status).toBe(200)
  return ((await response.json()) as { results: any[] }).results
}

const tex = (title: string, artist = 'Me') => text(`\\title "${title}"\n\\artist "${artist}"\n0.1.4 |`)

test('upload stores the exact bytes under artist and title', async () => {
  const env = setup()
  const bytes = fixture('ode-to-joy.atex')
  const [first] = await upload(env, ['whatever.atex', bytes])
  expect(first.song).toMatchObject({ title: 'Ode to Joy', path: 'Ludwig van Beethoven/Ode to Joy.atex', editable: true, linked: false })
  expect(new Uint8Array(readFileSync(join(env.library, first.song.path)))).toEqual(bytes)
})

test('a second song with the same name gets a number and overwrites nothing', async () => {
  const env = setup()
  const a = text('\\title "Same"\n\\artist "Me"\n0.1.4 |')
  const b = text('\\title "Same"\n\\artist "Me"\n5.1.4 |')
  const [first, second] = await upload(env, ['a.atex', a], ['b.atex', b])
  expect(second.song.path).toBe('Me/Same (2).atex')
  expect(new Uint8Array(readFileSync(join(env.library, first.song.path)))).toEqual(a)
})

test('bad files are refused by name without stopping good ones', async () => {
  const env = setup()
  const results = await upload(
    env,
    ['a.pdf', text('x')],
    ['big.atex', new Uint8Array(10 * 1024 * 1024 + 1)],
    ['broken.musicxml', text('x')],
    ['good.atex', tex('Good')],
  )
  expect(results.map(r => r.error?.code ?? 'ok')).toEqual(['unsupported-format', 'file-too-large', 'unreadable-file', 'ok'])
  expect(results.map(r => r.name)).toEqual(['a.pdf', 'big.atex', 'broken.musicxml', 'good.atex'])
})

test('alphaTex with mistakes is still accepted, named after the file', async () => {
  const env = setup()
  const [result] = await upload(env, ['My riff.atex', text('\\title "X"\n0.9.4 |')])
  expect(result.song).toMatchObject({ title: 'My riff', path: 'Unknown artist/My riff.atex' })
})

test('titles cannot escape the library or break the file system', async () => {
  const env = setup()
  const results = await upload(env, ['a.atex', tex('../../evil', '..')], ['b.atex', tex('x'.repeat(400))], ['c.atex', tex('.hidden', 'AC/DC: "live"?')])
  for (const { song } of results) {
    expect(existsSync(join(env.library, song.path))).toBe(true)
    expect(song.path.split('/')).toHaveLength(2)
    expect(song.path).not.toMatch(/(^|\/)\./)
  }
  expect(readdirSync(env.dataDir).sort().filter(f => !f.startsWith('app.db'))).toEqual(['library'])
})

test('scan adds dropped files and ignores hidden files, links and other types', async () => {
  const env = setup()
  put(env, 'folk/a.atex', tex('A'))
  put(env, '.git/b.atex', tex('B'))
  put(env, 'notes.txt', text('x'))
  put(env, 'untitled.musicxml', text('not xml'))
  symlinkSync(join(env.library, 'folk'), join(env.library, 'linked'))
  symlinkSync(join(env.library, 'folk/a.atex'), join(env.library, 'c.atex'))
  expect(await scanLibrary(env.ctx)).toMatchObject({ added: 2, moved: 0, missing: 0 })
  expect(listSongs(env.ctx).map(s => s.title)).toEqual(['A', 'untitled'])
  expect(await scanLibrary(env.ctx)).toMatchObject({ added: 0, moved: 0, missing: 0 })
})

test('a moved file keeps its identity and favorite', async () => {
  const env = setup()
  const [{ song }] = await upload(env, ['a.atex', tex('A')])
  await env.call('PUT', `/api/songs/${song.id}/favorite`, { favorite: true })
  mkdirSync(join(env.library, 'new'))
  renameSync(join(env.library, song.path), join(env.library, 'new/renamed.atex'))
  expect(await scanLibrary(env.ctx)).toMatchObject({ added: 0, moved: 1 })
  expect(listSongs(env.ctx)).toMatchObject([{ id: song.id, path: 'new/renamed.atex', favorite: true, unavailable: null }])
})

test('an edited file updates its title, and a broken edit keeps the old one', async () => {
  const env = setup()
  put(env, 'a.atex', tex('Old'))
  await scanLibrary(env.ctx)
  put(env, 'a.atex', tex('New title'))
  await scanLibrary(env.ctx)
  expect(listSongs(env.ctx)[0]?.title).toBe('New title')
  put(env, 'a.atex', text('\\title "Newer"\n0.9.4 | broken'))
  await scanLibrary(env.ctx)
  expect(listSongs(env.ctx)[0]?.title).toBe('New title')
})

test('a missing library folder keeps favorites and recovers when it returns', async () => {
  const env = setup()
  const [{ song }, { song: other }] = await upload(env, ['a.atex', tex('A')], ['b.atex', tex('B')])
  await env.call('PUT', `/api/songs/${song.id}/favorite`, { favorite: true })
  renameSync(env.library, `${env.library}-away`)
  await scanLibrary(env.ctx)
  expect(listSongs(env.ctx)).toMatchObject([{ id: song.id, favorite: true, unavailable: 'missing-file' }])
  renameSync(`${env.library}-away`, env.library)
  await scanLibrary(env.ctx)
  const after = listSongs(env.ctx)
  expect(after).toMatchObject([{ id: song.id, favorite: true, unavailable: null }, { title: other.title }])
})

test('a file touched without changes stays the same song', async () => {
  const env = setup()
  const [{ song }] = await upload(env, ['a.atex', tex('A')])
  utimesSync(join(env.library, song.path), 1, 1)
  expect(await scanLibrary(env.ctx)).toMatchObject({ added: 0, moved: 0, missing: 0 })
  expect(listSongs(env.ctx)).toHaveLength(1)
})

test('uploads during a scan are not lost, and scans can overlap', async () => {
  const env = setup()
  for (let i = 0; i < 30; i++) put(env, `s${i}.atex`, tex(`S${i}`))
  await Promise.all([scanLibrary(env.ctx), upload(env, ['x.atex', tex('X')]), scanLibrary(env.ctx), upload(env, ['y.atex', tex('Y')])])
  expect(listSongs(env.ctx)).toHaveLength(32)
})

test('delete removes the file and the song for good', async () => {
  const env = setup()
  const [{ song }] = await upload(env, ['a.atex', tex('A')])
  expect((await env.call('DELETE', `/api/songs/${song.id}`)).status).toBe(200)
  expect(existsSync(join(env.library, song.path))).toBe(false)
  expect((await env.call('GET', `/api/songs/${song.id}`)).status).toBe(404)
  await scanLibrary(env.ctx)
  expect(listSongs(env.ctx)).toEqual([])
})

test('file download returns exact bytes, a content hash, and a clear error when gone', async () => {
  const env = setup()
  const bytes = fixture('ode-to-joy.atex')
  const [{ song }] = await upload(env, ['a.atex', bytes])
  const response = await env.call('GET', `/api/songs/${song.id}/file`)
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
  expect(response.headers.get('etag')).toMatch(/^"[0-9a-f]{64}"$/)
  expect(response.headers.get('content-type')).toBe('application/octet-stream')
  expect(response.headers.get('content-disposition')).toMatch(/^attachment/)
  unlinkSync(join(env.library, song.path))
  const gone = await env.call('GET', `/api/songs/${song.id}/file`)
  expect(gone.status).toBe(404)
  expect(await gone.json()).toMatchObject({ error: { code: 'missing-file' } })
})

test('absurdly long titles are cut short instead of stalling the server', async () => {
  const env = setup()
  const long = `a${' .'.repeat(150_000)}b`
  const extra = { url: 'http://x.test/a.atex', title: long, artist: long, tags: [], license: '' }
  const start = performance.now()
  const linked = await addFile(env.ctx, { name: 'a.atex', bytes: text('0.1.4 |'), extra })
  const own = await addFile(env.ctx, { name: 'a.atex', bytes: tex(long) })
  expect(performance.now() - start).toBeLessThan(1500)
  expect([linked.title.length, own.title.length, own.artist.length].every(n => n <= 500)).toBe(true)
})

test('the server says while it is scanning', async () => {
  const env = setup()
  const scanning = async () => ((await (await env.call('GET', '/api/status')).json()) as { scanning: boolean }).scanning
  const scan = scanLibrary(env.ctx)
  expect(await scanning()).toBe(true)
  await scan
  expect(await scanning()).toBe(false)
})

test('a rescan requested during a scan still sees files added since', async () => {
  const env = setup()
  for (let i = 0; i < 20; i++) put(env, `s${i}.atex`, tex(`S${i}`))
  const first = scanLibrary(env.ctx)
  await new Promise(resolve => setTimeout(resolve, 5))
  put(env, 's0.atex', tex('Changed title'))
  put(env, 'late.atex', tex('Late'))
  await scanLibrary(env.ctx)
  await first
  const titles = listSongs(env.ctx).map(s => s.title)
  expect(titles).toContain('Late')
  expect(titles).toContain('Changed title')
})

test('a saved copy keeps its origin, tags and license while its file is missing', async () => {
  const env = setup()
  const extra = { url: 'http://x.test/a.atex', title: 'A', artist: 'Bach', tags: ['baroque'], license: 'CC0-1.0' }
  const song = await addFile(env.ctx, { name: 'a.atex', bytes: text('0.1.4 |'), extra })
  renameSync(env.library, `${env.library}-away`)
  await scanLibrary(env.ctx)
  renameSync(`${env.library}-away`, env.library)
  await scanLibrary(env.ctx)
  expect(listSongs(env.ctx)).toEqual([song])
})

test('uploading a missing song again brings back its favorite and setlist place', async () => {
  const env = setup()
  const [{ song }] = await upload(env, ['a.atex', tex('A')])
  await env.call('PUT', `/api/songs/${song.id}/favorite`, { favorite: true })
  unlinkSync(join(env.library, song.path))
  await scanLibrary(env.ctx)
  const [{ song: again }] = await upload(env, ['b.atex', tex('A')])
  expect(again).toMatchObject({ id: song.id, favorite: true, unavailable: null })
  expect(listSongs(env.ctx)).toHaveLength(1)
})

test.skipIf(process.getuid?.() === 0)('unreadable files and folders are skipped and reported, not fatal', async () => {
  const env = setup()
  put(env, 'locked/in.atex', tex('In'))
  put(env, 'secret.atex', tex('Secret'))
  put(env, 'good.atex', tex('Good'))
  await scanLibrary(env.ctx)
  put(env, 'secret.atex', tex('Secret changed'))
  put(env, 'new.atex', tex('New'))
  chmodSync(join(env.library, 'locked'), 0)
  chmodSync(join(env.library, 'secret.atex'), 0)
  const result = await scanLibrary(env.ctx)
  chmodSync(join(env.library, 'locked'), 0o755)
  expect(result).toMatchObject({ added: 1, missing: 0 })
  expect(result.unreadable.sort()).toEqual(['locked', 'secret.atex'])
  expect(listSongs(env.ctx).map(s => [s.title, s.unavailable])).toEqual([['Good', null], ['In', null], ['New', null], ['Secret', null]])
})

test('editing a saved copy keeps the title and artist its file does not have', async () => {
  const env = setup()
  const extra = { url: 'http://x.test/a.atex', title: 'Air: on G', artist: 'Bach', tags: [], license: '' }
  const song = await addFile(env.ctx, { name: 'a.atex', bytes: text('0.1.4 |'), extra })
  writeFileSync(join(env.library, song.path), '1.1.4 |  ')
  await scanLibrary(env.ctx)
  expect(listSongs(env.ctx)).toMatchObject([{ title: 'Air: on G', artist: 'Bach' }])
})
