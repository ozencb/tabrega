import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { expect, onTestFinished, test } from 'vitest'
import { isPublicAddress, safeFetch } from '../src/safe-fetch.ts'

async function serve(listener: RequestListener, address = '127.0.0.1') {
  const server = createServer(listener)
  await new Promise<void>(resolve => server.listen(0, address, resolve))
  onTestFinished(() => {
    server.closeAllConnections()
    server.close()
  })
  return (server.address() as AddressInfo).port
}

const code = (value: string) => expect.objectContaining({ code: value })

test.each([
  'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://0.0.0.0/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/',
  'http://10.0.0.1/', 'http://172.16.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/', 'http://100.64.0.1/',
  'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[64:ff9b::7f00:1]/', 'http://localhost/',
])('blocks %s', async url => {
  await expect(safeFetch(url, { maxBytes: 9, allowPrivate: false })).rejects.toEqual(code('private-address'))
})

test('public addresses pass the check', () => {
  expect(['1.1.1.1', '140.82.121.4', '2606:4700:4700::1111'].map(isPublicAddress)).toEqual([true, true, true])
})

test('refuses other protocols', async () => {
  await expect(safeFetch('file:///etc/passwd', { maxBytes: 9, allowPrivate: true })).rejects.toEqual(code('bad-url'))
})

test('checks the address again after a redirect', async () => {
  let reached = false
  const target = await serve((_, res) => {
    reached = true
    res.end('secret')
  })
  const hosts = ['127.0.0.1', 'localhost']
  for (const host of hosts) {
    const first = await serve((_, res) => res.writeHead(302, { location: `http://${host}:${target}/` }).end())
    let checks = 0
    const isAllowed = () => ++checks === 1
    await expect(safeFetch(`http://127.0.0.1:${first}/`, { maxBytes: 99, allowPrivate: false, isAllowed })).rejects.toEqual(code('private-address'))
  }
  expect(reached).toBe(false)
})

test('follows up to five redirects', async () => {
  const port = await serve((req, res) => {
    const left = Number(req.url?.slice(1))
    if (left) res.writeHead(302, { location: `/${left - 1}` }).end()
    else res.end('done')
  })
  const get = (n: number) => safeFetch(`http://127.0.0.1:${port}/${n}`, { maxBytes: 99, allowPrivate: true })
  expect(new TextDecoder().decode(await get(5))).toBe('done')
  await expect(get(6)).rejects.toEqual(code('too-many-redirects'))
})

test('limits size after decompression', async () => {
  const port = await serve((_, res) => res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync(Buffer.alloc(1_000_000))))
  await expect(safeFetch(`http://127.0.0.1:${port}/`, { maxBytes: 10_000, allowPrivate: true })).rejects.toEqual(code('too-large'))
  expect(await safeFetch(`http://127.0.0.1:${port}/`, { maxBytes: 1_000_000, allowPrivate: true })).toHaveLength(1_000_000)
})

test('gives up on a stalled answer', async () => {
  const port = await serve((_, res) => {
    res.writeHead(200)
    res.write('a')
  })
  await expect(safeFetch(`http://127.0.0.1:${port}/`, { maxBytes: 99, allowPrivate: true, timeoutMs: 200 })).rejects.toEqual(code('timeout'))
})

test('reports bad statuses and unreachable hosts', async () => {
  const port = await serve((_, res) => res.writeHead(404).end())
  await expect(safeFetch(`http://127.0.0.1:${port}/`, { maxBytes: 99, allowPrivate: true })).rejects.toMatchObject({ code: 'http-status', status: 404 })
  await expect(safeFetch('http://127.0.0.1:1/', { maxBytes: 99, allowPrivate: true })).rejects.toEqual(code('network'))
})
