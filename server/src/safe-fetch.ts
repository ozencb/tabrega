import ipaddr from 'ipaddr.js'
import { lookup as dnsLookup } from 'node:dns'
import { isIP, type LookupFunction } from 'node:net'
import { Agent, fetch } from 'undici'

const MAX_REDIRECTS = 5

export type SafeFetchCode = 'bad-url' | 'private-address' | 'too-large' | 'timeout' | 'http-status' | 'too-many-redirects' | 'network'

export class SafeFetchError extends Error {
  readonly code: SafeFetchCode
  readonly status: number | undefined

  constructor(code: SafeFetchCode, status?: number) {
    super(code)
    this.code = code
    this.status = status
  }
}

export interface SafeFetchOptions {
  maxBytes: number
  allowPrivate: boolean
  timeoutMs?: number
  isAllowed?: (ip: string) => boolean
}

export const isPublicAddress = (ip: string): boolean => ipaddr.process(ip).range() === 'unicast'

/** Checks every address a name resolves to, and connects to exactly those addresses. */
const guardedLookup = (isAllowed: (ip: string) => boolean): LookupFunction => (host, options, callback) => {
  dnsLookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '')
    if (!addresses.every(({ address }) => isAllowed(address))) return callback(new SafeFetchError('private-address'), '')
    if (options.all) return callback(null, addresses)
    callback(null, addresses[0]!.address, addresses[0]!.family)
  })
}

function parseTarget(target: string, base?: string): URL {
  if (!URL.canParse(target, base)) throw new SafeFetchError('bad-url')
  const url = new URL(target, base)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new SafeFetchError('bad-url')
  return url
}

function toSafeFetchError(error: unknown): SafeFetchError {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current instanceof SafeFetchError) return current
    if (current.name === 'TimeoutError') return new SafeFetchError('timeout')
  }
  return new SafeFetchError('network')
}

/** Downloads a URL chosen by a user without letting it reach the host's private network. */
export async function safeFetch(target: string, options: SafeFetchOptions): Promise<Uint8Array> {
  const isAllowed = options.allowPrivate ? () => true : (options.isAllowed ?? isPublicAddress)
  const agent = new Agent({ connect: { lookup: guardedLookup(isAllowed) } })
  const signal = AbortSignal.timeout(options.timeoutMs ?? 10_000)
  try {
    let url = parseTarget(target)
    for (let redirects = 0; ; redirects++) {
      // Node skips the DNS lookup, and the check inside it, when the host is already an address.
      const literal = url.hostname.replace(/^\[|\]$/g, '')
      if (isIP(literal) && !isAllowed(literal)) throw new SafeFetchError('private-address')

      const response = await fetch(url, { dispatcher: agent, redirect: 'manual', signal, headers: { 'user-agent': 'Tabrega' } })
      const location = response.headers.get('location')
      if (response.status >= 300 && response.status < 400 && location) {
        if (redirects === MAX_REDIRECTS) throw new SafeFetchError('too-many-redirects')
        await response.body?.cancel()
        url = parseTarget(location, url.href)
        continue
      }
      if (!response.ok) throw new SafeFetchError('http-status', response.status)

      const chunks: Uint8Array[] = []
      let size = 0
      for await (const chunk of response.body ?? []) {
        size += chunk.length
        if (size > options.maxBytes) throw new SafeFetchError('too-large')
        chunks.push(chunk)
      }
      return new Uint8Array(Buffer.concat(chunks))
    }
  } catch (error) {
    throw toSafeFetchError(error)
  } finally {
    void agent.destroy()
  }
}
