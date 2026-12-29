import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { fixture, setup } from './helpers.ts'

const TABLES = ['sources', 'songs', 'favorites', 'player_state', 'setlists', 'setlist_songs']

async function demo(overrides = {}) {
  const env = setup(overrides)
  mkdirSync(env.library, { recursive: true })
  writeFileSync(join(env.library, 'ode.atex'), fixture('ode-to-joy.atex'))
  await env.call('POST', '/api/library/rescan')
  const [{ id }] = (await (await env.call('GET', '/api/songs')).json()) as [{ id: number }]
  await env.call('POST', '/api/setlists', { name: 'Warm up' })
  await env.call('PUT', `/api/songs/${id}/player-state`, { speed: 70, loop: null, tracks: [], shownTracks: [0], staff: 'tab', click: false, countIn: false })
  env.ctx.config.demo = true
  const everything = () => ({
    files: readdirSync(env.library, { recursive: true }).map(String).sort(),
    song: readFileSync(join(env.library, 'ode.atex'), 'utf8'),
    tables: TABLES.map(table => env.ctx.db.prepare(`SELECT * FROM ${table}`).all()),
  })
  return { ...env, id, everything }
}

test('a demo refuses every request that could change something', async () => {
  const { app, call, id, everything } = await demo()
  const before = everything()
  const changing = app.routes.filter(({ method }) => !['GET', 'ALL'].includes(method))
  expect(changing.length).toBeGreaterThan(10)
  for (const { method, path } of changing) {
    const response = await call(method, path.replace(/:id\{.*?\}/, String(id)), { name: 'x', title: 'x', artist: '', favorite: true, url: 'https://example.com/a.atex' })
    expect([method, path, response.status]).toEqual([method, path, 403])
    expect(await response.json()).toMatchObject({ error: { code: 'demo' } })
  }
  expect(everything()).toEqual(before)
})

test('a demo can be read, without what the owner practiced', async () => {
  const { call, id } = await demo()
  expect(await (await call('GET', '/api/setlists')).json()).toMatchObject([{ name: 'Warm up' }])
  expect((await call('GET', `/api/songs/${id}/file`)).status).toBe(200)
  expect(await (await call('GET', `/api/songs/${id}`)).json()).toMatchObject({ song: { title: 'Ode to Joy' }, state: null })
  expect(await (await call('GET', '/api/last-played')).json()).toBeNull()
})

test('only the pages of a demo say that they are one', async () => {
  const webDir = mkdtempSync(join(tmpdir(), 'tabrega-web-'))
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><html lang="en"><title>app</title></html>')
  for (const isDemo of [true, false]) {
    const { call } = setup({ webDir, demo: isDemo })
    for (const path of ['/', '/songs/4/edit', '/index.html']) {
      const page = await call('GET', path)
      expect((await page.text()).includes('<html data-demo lang="en">')).toBe(isDemo)
      expect(page.headers.get('content-type')).toMatch(/^text\/html/)
      expect(page.headers.get('cache-control')).toBe('no-cache')
    }
  }
})
