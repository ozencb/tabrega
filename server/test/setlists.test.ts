import type { Setlist } from '@tabrega/shared/api'
import { expect, test } from 'vitest'
import { addFile } from '../src/library.ts'
import { listSongs } from '../src/songs.ts'
import { setup, text } from './helpers.ts'

test('setlists can be created, filled, reordered, renamed and deleted', async () => {
  const env = setup()
  const ids: number[] = []
  for (const title of ['A', 'B', 'C']) {
    ids.push((await addFile(env.ctx, { name: 'x.atex', bytes: text(`\\title "${title}"\n0.1.4 |`) })).id)
  }
  const [a, b, c] = ids as [number, number, number]
  const lists = async () => (await (await env.call('GET', '/api/setlists')).json()) as Setlist[]

  const created = (await (await env.call('POST', '/api/setlists', { name: ' Band ' })).json()) as Setlist
  expect(created).toEqual({ id: created.id, name: 'Band', songIds: [] })
  const url = `/api/setlists/${created.id}`

  await env.call('PUT', url, { songIds: [a, b, a, c] })
  expect(await (await env.call('PUT', url, { songIds: [c, a, b, a] })).json()).toEqual({ ...created, songIds: [c, a, b, a] })
  await env.call('PUT', url, { name: 'Gig' })
  expect(await lists()).toEqual([{ id: created.id, name: 'Gig', songIds: [c, a, b, a] }])

  for (const body of [{ songIds: [999] }, { name: ' ' }]) expect((await env.call('PUT', url, body)).status).toBe(400)
  expect((await env.call('POST', '/api/setlists', { name: '' })).status).toBe(400)
  expect((await env.call('PUT', '/api/setlists/999', { name: 'x' })).status).toBe(404)
  expect((await lists())[0]?.songIds).toEqual([c, a, b, a])

  await env.call('DELETE', `/api/songs/${a}`)
  expect((await lists())[0]?.songIds).toEqual([c, b])

  expect((await env.call('DELETE', url)).status).toBe(200)
  expect(await lists()).toEqual([])
  expect(listSongs(env.ctx)).toHaveLength(2)
})

test('a linked song that was already saved is added as the saved copy', async () => {
  const env = setup()
  const copy = await addFile(env.ctx, {
    name: 'x.atex',
    bytes: text('0.1.4 |'),
    extra: { url: 'http://x.test/a.atex', title: 'A', artist: '', tags: [], license: '' },
  })
  const { lastInsertRowid } = env.ctx.db.prepare(`INSERT INTO songs (source_id, path, title, url, search) VALUES (2, 'a.atex', 'A', 'http://x.test/a.atex', 'a')`).run()
  const list = (await (await env.call('POST', '/api/setlists', { name: 'Set' })).json()) as Setlist
  const updated = await env.call('PUT', `/api/setlists/${list.id}`, { songIds: [Number(lastInsertRowid)] })
  expect(await updated.json()).toMatchObject({ songIds: [copy.id] })
})
