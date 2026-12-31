import type { Song } from '@tabrega/shared/api'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { addFile, hashBytes, scanLibrary } from '../src/library.ts'
import { readMetadata } from '../src/metadata.ts'
import { blankSong } from '../src/new-song.ts'
import { listSongs } from '../src/songs.ts'
import { fixture, setup, text } from './helpers.ts'

const original = '\\title "A"\n\\artist "Me"\n0.1.4 |'

async function withSong() {
  const env = setup()
  const song = await addFile(env.ctx, { name: 'a.atex', bytes: text(original) })
  const file = join(env.library, song.path)
  const save = async (body: string, baseHash = hashBytes(text(original))) => {
    const response = await env.call('PUT', `/api/songs/${song.id}/source`, { text: body, baseHash })
    return { status: response.status, json: (await response.json()) as any }
  }
  return { env, song, file, save }
}

test('a blank song keeps quotes, slashes and accents in its title', async () => {
  expect(await readMetadata(text(blankSong('Say "hi" \\ there', 'Ünal')))).toMatchObject({ title: 'Say "hi" \\ there', artist: 'Ünal' })
  expect(blankSong('My song', 'Me')).toBe(
    '\\title "My song"\n\\artist "Me"\n\\tempo 120\n\\track "Guitar"\n\\tuning (E4 B3 G3 D3 A2 E2)\n\nr.1 |\n',
  )
})

test('new songs are created in the library', async () => {
  const env = setup()
  const created = await env.call('POST', '/api/songs/new', { title: ' Riff ', artist: '' })
  expect(await created.json()).toMatchObject({ title: 'Riff', artist: '', path: 'Unknown artist/Riff.atex', editable: true })
  expect((await env.call('POST', '/api/songs/new', { title: '  ', artist: '' })).status).toBe(400)
})

test('saving writes the text, updates the title and keeps the path', async () => {
  const { song, file, save, env } = await withSong()
  const next = original.replace('"A"', '"Ağıt"')
  const { status, json } = await save(next)
  expect(status).toBe(200)
  expect(json.hash).toBe(hashBytes(text(next)))
  expect(json.song).toMatchObject({ id: song.id, title: 'Ağıt', path: song.path })
  expect(readFileSync(file, 'utf8')).toBe(next)
  expect(readdirSync(join(file, '..'))).toHaveLength(1)
  expect(await scanLibrary(env.ctx)).toMatchObject({ added: 0, moved: 0, missing: 0 })
  expect((await save(original, json.hash)).status).toBe(200)
})

test('saving never overwrites a file that changed on disk', async () => {
  const { file, save } = await withSong()
  writeFileSync(file, 'changed elsewhere')
  const { status, json } = await save('mine')
  expect([status, json.error.code]).toEqual([409, 'changed-on-disk'])
  expect(readFileSync(file, 'utf8')).toBe('changed elsewhere')
})

test('two saves from the same version cannot both win', async () => {
  const { save } = await withSong()
  const results = await Promise.all([save('\\title "X"\n0.1.4 |'), save('\\title "Y"\n0.1.4 |')])
  expect(results.map(r => r.status).sort()).toEqual([200, 409])
})

test('text with mistakes is saved but keeps the old title, even after a rescan', async () => {
  const { env, file, save } = await withSong()
  const broken = '\\title "B"\n0.9.4 |'
  expect((await save(broken)).json.song).toMatchObject({ title: 'A', artist: 'Me' })
  expect(readFileSync(file, 'utf8')).toBe(broken)
  await scanLibrary(env.ctx)
  expect(listSongs(env.ctx)[0]?.title).toBe('A')
})

test('only alphaTex songs in the library can be edited', async () => {
  const env = setup()
  mkdirSync(env.library, { recursive: true })
  writeFileSync(join(env.library, 'a.musicxml'), fixture('ode-to-joy.musicxml'))
  await scanLibrary(env.ctx)
  const song = listSongs(env.ctx)[0]!
  const response = await env.call('PUT', `/api/songs/${song.id}/source`, { text: 'x', baseHash: 'x' })
  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({ error: { code: 'not-editable' } })
  expect(((await (await env.call('GET', `/api/songs/${song.id}`)).json()) as { song: Song }).song.editable).toBe(false)
})
