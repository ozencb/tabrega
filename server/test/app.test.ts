import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { HttpError } from '../src/context.ts'
import { setup } from './helpers.ts'

const post = (app: ReturnType<typeof setup>['app'], headers: Record<string, string>) =>
  app.request('/api/ping', { method: 'POST', headers: { host: 'tabs.test', ...headers } })

function withPing(overrides = {}) {
  const { app } = setup(overrides)
  app.post('/api/ping', c => c.json({ ok: true }))
  return app
}

test('changing requests need an origin that matches the host', async () => {
  const app = withPing()
  const missing = await post(app, {})
  expect(missing.status).toBe(403)
  expect(await missing.json()).toMatchObject({ error: { code: 'bad-origin' } })
  expect((await post(app, { origin: 'http://evil.test' })).status).toBe(403)
  expect((await post(app, { origin: 'null' })).status).toBe(403)
  expect((await post(app, { origin: 'http://tabs.test' })).status).toBe(200)
})

test('a configured public origin is the only one accepted', async () => {
  const app = withPing({ publicOrigin: 'https://tabs.example' })
  expect((await post(app, { origin: 'https://tabs.example' })).status).toBe(200)
  expect((await post(app, { origin: 'http://tabs.test' })).status).toBe(403)
})

test('every response carries the security headers', async () => {
  const { app } = setup()
  for (const response of [await app.request('/api/nope'), await post(app, {})]) {
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-security-policy')).toContain("default-src 'self'")
  }
})

test('unknown API paths answer with a JSON error', async () => {
  const { app } = setup()
  const response = await app.request('/api/nope')
  expect(response.status).toBe(404)
  expect(await response.json()).toMatchObject({ error: { code: 'not-found' } })
})

test('known errors keep their message, unexpected ones hide it', async () => {
  const { app } = setup()
  app.get('/api/known', () => {
    throw new HttpError(409, 'conflict', 'Try again.')
  })
  app.get('/api/boom', () => {
    throw new Error('secret detail')
  })
  const known = await app.request('/api/known')
  expect(known.status).toBe(409)
  expect(await known.json()).toEqual({ error: { code: 'conflict', message: 'Try again.' } })
  const boom = await app.request('/api/boom')
  expect(boom.status).toBe(500)
  expect(await boom.text()).not.toMatch(/secret|at /)
})

test('serves the web app, with long caching for hashed assets only', async () => {
  const webDir = mkdtempSync(join(tmpdir(), 'tabrega-web-'))
  mkdirSync(join(webDir, 'assets'))
  writeFileSync(join(webDir, 'index.html'), '<title>app</title>')
  writeFileSync(join(webDir, 'assets/main-abc123.js'), 'x')
  const { app } = setup({ webDir })
  const page = await app.request('/songs/4/edit')
  expect(await page.text()).toContain('<title>app</title>')
  expect(page.headers.get('cache-control')).toBe('no-cache')
  const asset = await app.request('/assets/main-abc123.js')
  expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  expect((await app.request('/assets/gone.js')).status).toBe(404)
  expect((await app.request('/api/nope')).status).toBe(404)
})
