import type { Added, ApiError, PlayerState, Setlist, Song, Source } from '@tabrega/shared/api'
import { forVisitor, isDemo } from './demo.ts'

export class ApiFailure extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const isForm = body instanceof FormData
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      // Lets small changes finish when the page is closed right after them.
      keepalive: /\/(player-state|favorite)$/.test(path),
      ...(body === undefined ? {} : { body: isForm ? body : JSON.stringify(body) }),
      ...(body === undefined || isForm ? {} : { headers: { 'Content-Type': 'application/json' } }),
    })
  } catch {
    throw new ApiFailure('offline', 'The Tabrega server did not answer. Check that it is running, then try again.')
  }
  if (response.ok) return response
  const failure = (await response.json().catch(() => null)) as ApiError | null
  throw new ApiFailure(failure?.error.code ?? 'unknown', failure?.error.message ?? `The server answered with error ${response.status}.`)
}

const json = async <T>(method: string, path: string, body?: unknown): Promise<T> => (await send(method, path, body)).json()

export interface LastPlayed {
  song: Song
  state: PlayerState
}

export type UploadResult = ({ name: string; error?: undefined } & Added) | { name: string; error: ApiError['error'] }

const server = {
  songs: (source?: number) => json<Song[]>('GET', source ? `/songs?source=${source}` : '/songs'),
  song: (id: number) => json<{ song: Song; state: PlayerState | null }>('GET', `/songs/${id}`),
  songFile: async (id: number): Promise<{ bytes: Uint8Array; hash: string }> => {
    const response = await send('GET', `/songs/${id}/file`)
    return { bytes: new Uint8Array(await response.arrayBuffer()), hash: response.headers.get('etag')?.replace(/^W\/|"/g, '') ?? '' }
  },
  upload: (files: File[]) => {
    const form = new FormData()
    for (const file of files) form.append('files', file)
    return json<{ results: UploadResult[] }>('POST', '/songs', form)
  },
  newSong: (title: string, artist: string) => json<Song>('POST', '/songs/new', { title, artist }),
  deleteSong: (id: number) => json('DELETE', `/songs/${id}`),
  saveCopy: (id: number) => json<Added>('POST', `/songs/${id}/save`),
  saveText: (id: number, text: string, baseHash: string) => json<{ song: Song; hash: string }>('PUT', `/songs/${id}/source`, { text, baseHash }),
  setFavorite: (id: number, favorite: boolean) => json<Song>('PUT', `/songs/${id}/favorite`, { favorite }),
  setPlayerState: (id: number, state: PlayerState) => json('PUT', `/songs/${id}/player-state`, state),
  lastPlayed: () => json<LastPlayed | null>('GET', '/last-played'),
  status: () => json<{ scanning: boolean }>('GET', '/status'),
  rescan: () => json<{ added: number; moved: number; missing: number; unreadable: string[] }>('POST', '/library/rescan'),
  sources: () => json<Source[]>('GET', '/sources'),
  addSource: (url: string) => json<{ source: Source; skipped: number }>('POST', '/sources', { url }),
  refreshSource: (id: number) => json<{ source: Source; skipped: number }>('POST', `/sources/${id}/refresh`),
  refreshStale: () => json<{ refreshed: number }>('POST', '/sources/refresh-stale'),
  removeSource: (id: number) => json('DELETE', `/sources/${id}`),
  setlists: () => json<Setlist[]>('GET', '/setlists'),
  createSetlist: (name: string) => json<Setlist>('POST', '/setlists', { name }),
  updateSetlist: (id: number, change: { name?: string; songIds?: number[] }) => json<Setlist>('PUT', `/setlists/${id}`, change),
  deleteSetlist: (id: number) => json('DELETE', `/setlists/${id}`),
}

export type Api = typeof server

export const api: Api = isDemo ? forVisitor(server, () => sessionStorage) : server
