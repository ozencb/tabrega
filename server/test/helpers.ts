import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'
import { createApp } from '../src/app.ts'
import type { Config, Context } from '../src/context.ts'
import { openDb } from '../src/db.ts'

export const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../fixtures/${name}`, import.meta.url)))
export const text = (value: string) => new TextEncoder().encode(value)

export function setup(overrides: Partial<Config> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'tabrega-'))
  const config: Config = { dataDir, host: '127.0.0.1', port: 0, allowPrivateSources: false, publicOrigin: null, webDir: null, demo: false, ...overrides }
  const db = openDb(join(dataDir, 'app.db'))
  onTestFinished(() => {
    db.close()
  })
  const ctx: Context = { db, config }
  const app = createApp(ctx)

  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const isForm = body instanceof FormData
    return app.request(path, {
      method,
      headers: {
        host: 'tabs.local',
        origin: 'http://tabs.local',
        ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: isForm ? body : JSON.stringify(body) }),
    })
  }
  return { ctx, app, call, dataDir, library: join(dataDir, 'library') }
}
