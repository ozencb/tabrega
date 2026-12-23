import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { getSounds } from '../get-jam-sounds.ts'

const CONTENT = 'pretend these are sounds'
const sha256 = createHash('sha256').update(CONTENT).digest('hex')
let stop = () => {}
afterEach(() => stop())

async function host(status = 200) {
  let requests = 0
  const server = createServer((_, res) => {
    requests++
    res.writeHead(status).end(CONTENT)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  stop = () => void server.close()
  const file = join(mkdtempSync(join(tmpdir(), 'tabrega-sounds-')), 'sounds/a.sf3')
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/a.sf3`, file, requests: () => requests }
}

test('downloads the sounds once', async () => {
  const { url, file, requests } = await host()
  expect(await getSounds({ url, sha256, file })).toBe('downloaded')
  expect(readFileSync(file, 'utf8')).toBe(CONTENT)
  expect(await getSounds({ url, sha256, file })).toBe('kept')
  expect(requests()).toBe(1)
  expect(readdirSync(dirname(file))).toEqual(['a.sf3'])
})

test('refuses another version and leaves nothing behind', async () => {
  const { url, file } = await host()
  await expect(getSounds({ url, sha256: '0'.repeat(64), file })).rejects.toThrow('The sound file is not the expected version.')
  expect(existsSync(file)).toBe(false)
  expect(readdirSync(dirname(file))).toEqual([])
})

test('replaces a damaged file', async () => {
  const { url, file } = await host()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, 'half')
  expect(await getSounds({ url, sha256, file })).toBe('downloaded')
  expect(readFileSync(file, 'utf8')).toBe(CONTENT)
})

test('says when the download fails', async () => {
  const { url, file } = await host(404)
  await expect(getSounds({ url, sha256, file })).rejects.toThrow('404')
})
