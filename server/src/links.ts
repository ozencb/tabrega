import { songExtension } from '@tabrega/shared/formats'
import { HttpError } from './context.ts'

export interface Link {
  kind: 'collection' | 'file'
  url: string
}

const RAW = 'https://raw.githubusercontent.com'

function fromGitHub(url: URL): string | null {
  const [owner, repo, view, ...rest] = url.pathname.split('/').filter(Boolean)
  if (!owner || !repo) return null
  const base = `${RAW}/${owner}/${repo.replace(/\.git$/, '')}`
  if (!view) return `${base}/HEAD/collection.json`
  return view === 'blob' && rest.length > 1 ? `${base}/${rest.join('/')}` : null
}

export function resolveLink(input: string): Link {
  const unsupported = new HttpError(
    400,
    'unsupported-link',
    'This link is not supported. Use a GitHub repository, a collection.json file, or a single .atex or .musicxml file.',
  )
  const typed = input.trim()
  if (!URL.canParse(typed)) throw unsupported
  const url = new URL(typed)
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw unsupported
  url.hash = ''

  const resolved = /^(www\.)?github\.com$/.test(url.hostname) ? fromGitHub(url) : url.href
  if (!resolved) throw unsupported
  const { pathname } = new URL(resolved)
  if (pathname.toLowerCase().endsWith('.json')) return { kind: 'collection', url: resolved }
  if (songExtension(pathname)) return { kind: 'file', url: resolved }
  throw unsupported
}

export function songUrl(indexUrl: string, path: string): string {
  return new URL(path.split('/').map(encodeURIComponent).join('/'), indexUrl).href
}

export function fileNameOf(url: string): string {
  const name = new URL(url).pathname.split('/').at(-1) ?? ''
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}
