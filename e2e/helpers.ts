import { test as base, expect, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('../server/src/index.ts', import.meta.url))
export const odeToJoy = readFileSync(new URL('../fixtures/ode-to-joy.atex', import.meta.url), 'utf8')
export const odeToJoyXml = readFileSync(new URL('../fixtures/ode-to-joy.musicxml', import.meta.url), 'utf8')
export const tex = (title: string, artist = 'Traditional') => odeToJoy.replace('Ode to Joy', title).replace('Ludwig van Beethoven', artist)

export interface TestApp {
  url: string
  library: string
  /** Writes a song file and rescans. */
  add(path: string, content: string): Promise<void>
  call<T = any>(method: string, path: string, body?: unknown): Promise<T>
}

/** A website with a collection on it. */
export interface Site {
  url: string
  files: Map<string, string>
  setCollection(name: string, songs: { path: string; title: string; content?: string }[], extra?: unknown[]): string
  stop(): void
}

export const test = base.extend<{ app: TestApp; site: Site; isPhone: boolean; demo: Record<string, string> | null }>({
  /** Runs the server as a demo with these song files. */
  demo: [null, { option: true }],

  app: async ({ page, demo }, use) => {
    const dataDir = mkdtempSync(join(tmpdir(), 'tabrega-e2e-'))
    const library = join(dataDir, 'library')
    if (demo) mkdirSync(library)
    for (const [path, content] of Object.entries(demo ?? {})) writeFileSync(join(library, path), content)
    const server = spawn(process.execPath, [entry], {
      env: { ...process.env, DATA_DIR: dataDir, PORT: '0', ALLOW_PRIVATE_SOURCES: 'true', DEMO_MODE: String(demo !== null) },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const url = await new Promise<string>((resolve, reject) => {
      server.stdout.on('data', chunk => {
        const match = /http:\/\/\S+/.exec(String(chunk))
        if (match) resolve(match[0])
      })
      server.on('exit', code => reject(new Error(`server exited with ${code}`)))
    })

    const problems: string[] = []
    page.on('pageerror', error => problems.push(`page error: ${error.message}`))
    await page.addInitScript(() =>
      addEventListener('securitypolicyviolation', event => console.error(`blocked by policy: ${event.violatedDirective} ${event.blockedURI}`)),
    )
    page.on('console', message => {
      if (message.text().startsWith('blocked by policy')) problems.push(message.text())
    })
    page.on('request', request => {
      if (!/^(blob:|data:)/.test(request.url()) && !request.url().startsWith(url)) problems.push(`request to ${request.url()}`)
    })

    const call: TestApp['call'] = async (method, path, body) => {
      const response = await fetch(url + path, {
        method,
        headers: { origin: url, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
      return response.json()
    }
    await use({
      url,
      library,
      call,
      async add(path, content) {
        mkdirSync(dirname(join(library, path)), { recursive: true })
        writeFileSync(join(library, path), content)
        await call('POST', '/api/library/rescan')
      },
    })
    const exited = new Promise(resolve => server.on('exit', resolve))
    server.kill()
    await exited
    rmSync(dataDir, { recursive: true, force: true })
    expect(problems).toEqual([])
  },

  site: async ({}, use) => {
    const files = new Map<string, string>()
    const server = createServer((req, res) => {
      const body = files.get(decodeURIComponent(req.url ?? ''))
      if (body === undefined) res.writeHead(404).end()
      else res.end(body)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const stop = () => {
      server.closeAllConnections()
      server.close()
    }
    await use({
      url,
      files,
      stop,
      setCollection(name, songs, extra = []) {
        for (const { path, title, content } of songs) files.set(`/${path}`, content ?? tex(title))
        const listed = songs.map(({ path, title }) => ({ path, title, artist: 'Traditional' }))
        files.set('/collection.json', JSON.stringify({ format: 'tabrega-collection', version: 1, name, songs: [...listed, ...extra] }))
        return `${url}/collection.json`
      },
    })
    stop()
  },

  isPhone: async ({ viewport }, use) => use((viewport?.width ?? 1280) < 700),
})

export { expect }

export const songs = (page: Page) => page.getByRole('list', { name: 'Songs' }).getByRole('listitem')

export async function openSidebar(page: Page, isPhone: boolean) {
  if (isPhone) await page.getByRole('button', { name: 'Open menu' }).click()
}
