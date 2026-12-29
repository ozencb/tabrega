import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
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

const address = (child: ReturnType<typeof start>) =>
  new Promise<string>((resolve, reject) => {
    child.stdout.on('data', chunk => {
      const match = /http:\/\/\S+/.exec(String(chunk))
      if (match) resolve(match[0])
    })
    child.on('exit', () => reject(new Error('exited early')))
  })

test('starts, answers and stops on SIGTERM', async () => {
  const child = start({ DATA_DIR: mkdtempSync(join(tmpdir(), 'tabrega-')), PORT: '0' })
  const url = await address(child)
  expect((await fetch(new URL('/api/nope', url))).status).toBe(404)
  child.kill('SIGTERM')
  expect(await new Promise(resolve => child.on('exit', resolve))).toBe(0)
})

const otherAddress = Object.values(networkInterfaces())
  .flat()
  .find(found => found?.family === 'IPv4' && !found.internal)?.address

test.skipIf(!otherAddress)('other devices can connect only when HOST allows it', async () => {
  for (const [env, reachable] of [[{}, false], [{ HOST: '0.0.0.0' }, true]] as const) {
    const child = start({ DATA_DIR: mkdtempSync(join(tmpdir(), 'tabrega-')), PORT: '0', ...env })
    const { port } = new URL(await address(child))
    const answered = await fetch(`http://${otherAddress}:${port}/api/status`).then(() => true, () => false)
    child.kill()
    expect(answered).toBe(reachable)
  }
})

async function failure(env: Record<string, string>) {
  const child = start({ PORT: '0', ...env })
  let stderr = ''
  child.stderr.on('data', chunk => (stderr += chunk))
  const code = await new Promise(resolve => child.on('exit', resolve))
  return { code, stderr }
}

test('explains a PUBLIC_ORIGIN that is not a full address', async () => {
  const { code, stderr } = await failure({ DATA_DIR: mkdtempSync(join(tmpdir(), 'tabrega-')), PUBLIC_ORIGIN: 'tabs.example.com' })
  expect(code).toBe(1)
  expect(stderr).toContain('PUBLIC_ORIGIN')
  expect(stderr).toContain('https://tabs.example.com')
})

test('explains a damaged database and says the songs are safe', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'tabrega-'))
  writeFileSync(join(dataDir, 'app.db'), 'not a database, but long enough to look at. '.repeat(100))
  const { code, stderr } = await failure({ DATA_DIR: dataDir })
  expect(code).toBe(1)
  expect(stderr).toContain(join(dataDir, 'app.db'))
  expect(stderr).toContain('Your songs are not affected')
  expect(stderr).not.toContain('    at ')
})
