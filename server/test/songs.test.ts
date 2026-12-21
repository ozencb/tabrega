import { DEFAULT_PLAYER_STATE, type Song } from '@tabrega/shared/api'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect, test } from 'vitest'
import { addFile } from '../src/library.ts'
import { setup, text } from './helpers.ts'

const add = (env: ReturnType<typeof setup>, title: string, artist: string) =>
  addFile(env.ctx, { name: 'x.atex', bytes: text(`\\title "${title}"\n\\artist "${artist}"\n0.1.4 |`) })

const titles = async (env: ReturnType<typeof setup>, query: string) =>
  ((await (await env.call('GET', `/api/songs${query}`)).json()) as Song[]).map(s => s.title)

test('search ignores accents and case and treats symbols literally', async () => {
  const env = setup()
  await add(env, 'Lágrima', 'Francisco Tárrega')
  await add(env, '100% Blues', 'Me')
  await add(env, 'Another', 'Me')
  expect(await titles(env, '')).toEqual(['100% Blues', 'Another', 'Lágrima'])
  expect(await titles(env, '?q=tarrega')).toEqual(['Lágrima'])
  expect(await titles(env, `?q=${encodeURIComponent('100%')}`)).toEqual(['100% Blues'])
  expect(await titles(env, '?q=%25')).toEqual(['100% Blues'])
  expect(await titles(env, '?source=1')).toHaveLength(3)
  expect(await titles(env, '?source=2')).toEqual([])
})

test('player state round-trips and rejects nonsense', async () => {
  const env = setup()
  const song = await add(env, 'A', 'Me')
  const url = `/api/songs/${song.id}/player-state`
  const state = { ...DEFAULT_PLAYER_STATE, speed: 75, loop: { startBar: 4, endBar: 7 } }
  expect(await (await env.call('GET', `/api/songs/${song.id}`)).json()).toEqual({ song, state: null })
  expect((await env.call('PUT', url, state)).status).toBe(200)
  expect(await (await env.call('GET', `/api/songs/${song.id}`)).json()).toEqual({ song, state })
  expect((await env.call('PUT', url, { ...state, speed: 500 })).status).toBe(400)
  expect((await env.call('PUT', '/api/songs/999/player-state', state)).status).toBe(404)
  expect((await env.app.request(url, { method: 'PUT', body: '{', headers: { host: 'a', origin: 'http://a' } })).status).toBe(400)
})

test('last played is the most recently opened song', async () => {
  const env = setup()
  expect(await (await env.call('GET', '/api/last-played')).json()).toBeNull()
  const [a, b] = [await add(env, 'A', 'Me'), await add(env, 'B', 'Me')]
  for (const song of [a, b, a]) {
    await env.call('PUT', `/api/songs/${song.id}/player-state`, DEFAULT_PLAYER_STATE)
    await sleep(3)
  }
  expect(await (await env.call('GET', '/api/last-played')).json()).toEqual({ song: a, state: DEFAULT_PLAYER_STATE })
})

test('favorites can be set and cleared', async () => {
  const env = setup()
  const song = await add(env, 'A', 'Me')
  const url = `/api/songs/${song.id}/favorite`
  expect(await (await env.call('PUT', url, { favorite: true })).json()).toMatchObject({ favorite: true })
  await env.call('PUT', url, { favorite: true })
  expect(await (await env.call('PUT', url, { favorite: false })).json()).toMatchObject({ favorite: false })
  expect((await env.call('PUT', '/api/songs/999/favorite', { favorite: true })).status).toBe(404)
})
