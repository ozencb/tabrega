import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url))
const start = (env: Record<string, string>) => spawn(process.execPath, [entry], { env: { ...process.env, ...env } })

test('explains a data folder it cannot write to', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'tabrega-')), 'file')
  writeFileSync(file, '')
  const dataDir = join(file, 'data')
  const child = start({ DATA_DIR: dataDir, PORT: '0' })
  let stderr = ''
  child.stderr.on('data', chunk => (stderr += chunk))
  const code = await new Promise(resolve => child.on('exit', resolve))
  expect(code).toBe(1)
  expect(stderr).toContain(dataDir)
  expect(stderr).toContain('not writable')
  expect(stderr).not.toContain('    at ')
})

test('starts, answers and stops on SIGTERM', async () => {
  const child = start({ DATA_DIR: mkdtempSync(join(tmpdir(), 'tabrega-')), PORT: '0' })
  const url = await new Promise<string>((resolve, reject) => {
    child.stdout.on('data', chunk => {
      const match = /http:\/\/\S+/.exec(String(chunk))
      if (match) resolve(match[0])
    })
    child.on('exit', () => reject(new Error('exited early')))
  })
  expect((await fetch(new URL('/api/nope', url))).status).toBe(404)
  child.kill('SIGTERM')
  expect(await new Promise(resolve => child.on('exit', resolve))).toBe(0)
})
