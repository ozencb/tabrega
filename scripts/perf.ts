import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const SONGS = 10_000
const dataDir = mkdtempSync(join(tmpdir(), 'tabrega-perf-'))
const results: { check: string; measured: string; budget: string; ok: boolean }[] = []

function report(check: string, value: number, budget: number, unit = 'ms') {
  results.push({ check, measured: `${value.toFixed(0)} ${unit}`, budget: `${budget} ${unit}`, ok: value <= budget })
}

async function time(task: () => Promise<unknown>): Promise<number> {
  const start = performance.now()
  await task()
  return performance.now() - start
}

for (let i = 0; i < SONGS; i++) {
  const folder = join(dataDir, 'library', `Artist ${i % 500}`)
  if (i < 500) mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `Song ${i}.atex`), `\\title "Song ${i}"\n\\artist "Artist ${i % 500}"\n${'0.1.4 1.1.4 3.1.4 0.2.4 | '.repeat(16)}`)
}

const server = spawn(process.execPath, [fileURLToPath(new URL('../server/src/index.ts', import.meta.url))], {
  env: { ...process.env, DATA_DIR: dataDir, PORT: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
})

try {
  let url = ''
  const start = performance.now()
  for await (const chunk of server.stdout) {
    url = /http:\/\/\S+/.exec(String(chunk))?.[0] ?? ''
    if (url) break
  }
  const songs = () => fetch(`${url}/api/songs`).then(r => r.json() as Promise<unknown[]>)
  await songs()
  report('server answers before the first scan ends', performance.now() - start, 1000)

  let slowest = 0
  while ((await songs()).length < SONGS) {
    slowest = Math.max(slowest, await time(() => fetch(`${url}/api/last-played`).then(r => r.text())))
    await sleep(250)
  }
  report(`first scan of ${SONGS} songs`, performance.now() - start, 60_000)
  report('slowest answer during that scan', slowest, 100)

  const lists: number[] = []
  for (let i = 0; i < 20; i++) lists.push(await time(songs))
  report(`list ${SONGS} songs (p95)`, lists.sort((a, b) => a - b)[18]!, 100)
  report('rescan with no changes', await time(() => fetch(`${url}/api/library/rescan`, { method: 'POST', headers: { origin: url } }).then(r => r.text())), 3000)

  const dist = fileURLToPath(new URL('../web/dist/', import.meta.url))
  const scripts = [...readFileSync(join(dist, 'index.html'), 'utf8').matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)]
  const bytes = scripts.reduce((sum, [, path]) => sum + gzipSync(readFileSync(join(dist, path!))).length, 0)
  report('library page JavaScript, gzipped', bytes / 1000, 150, 'KB')

  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(url)
    await page.getByRole('listitem').first().waitFor()
    const keystrokes: number[] = []
    for (const query of ['s', 'so', 'song', 'song 9', 'song 99', 'song 9', 'artist 12', '']) {
      keystrokes.push(
        await page.evaluate(async value => {
          const input = document.querySelector<HTMLInputElement>('input[type=search]')!
          const before = document.querySelector('main ul')?.getAttribute('style')
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
          const start = performance.now()
          input.dispatchEvent(new Event('input', { bubbles: true }))
          const isUpdated = () => document.querySelector('main ul')?.getAttribute('style') !== before
          while (!isUpdated() && performance.now() - start < 200) await new Promise(requestAnimationFrame)
          // Queries that match every song change nothing, so they only count until the next frame.
          return isUpdated() ? performance.now() - start : 0
        }, query),
      )
    }
    report('slowest search keystroke', Math.max(...keystrokes), 50)
  } finally {
    await browser.close()
  }
} finally {
  server.kill()
  rmSync(dataDir, { recursive: true })
}

console.table(results)
if (results.some(result => !result.ok)) process.exit(1)
