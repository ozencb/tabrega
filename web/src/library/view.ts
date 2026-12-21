import type { Setlist, Song } from '@tabrega/shared/api'
import { matchesSearch, searchText } from '@tabrega/shared/search'

export type View = { kind: 'all' } | { kind: 'favorites' } | { kind: 'source'; id: number } | { kind: 'setlist'; id: number }

export function viewFrom(params: URLSearchParams): View {
  const source = Number(params.get('source'))
  const setlist = Number(params.get('setlist'))
  if (setlist) return { kind: 'setlist', id: setlist }
  if (source) return { kind: 'source', id: source }
  return params.get('view') === 'favorites' ? { kind: 'favorites' } : { kind: 'all' }
}

export interface ListedSong {
  song: Song
  text: string
}

const listed = new WeakMap<Song, ListedSong>()

function toListed(song: Song): ListedSong {
  let entry = listed.get(song)
  if (!entry) {
    entry = { song, text: searchText(song.title, song.artist, song.album, ...song.tags) }
    listed.set(song, entry)
  }
  return entry
}

export function songsInView(songs: Song[], view: View, setlists: Setlist[]): ListedSong[] {
  if (view.kind === 'favorites') return songs.filter(song => song.favorite).map(toListed)
  if (view.kind !== 'setlist') return songs.map(toListed)
  const byId = new Map(songs.map(song => [song.id, song]))
  const ids = setlists.find(list => list.id === view.id)?.songIds ?? []
  return ids.flatMap(id => byId.get(id) ?? []).map(toListed)
}

export const search = (songs: ListedSong[], query: string): ListedSong[] =>
  query.trim() ? songs.filter(entry => matchesSearch(entry.text, query)) : songs

export function whyUnavailable(song: Song): string {
  switch (song.unavailable) {
    case 'missing-file':
      return `The file ${song.path} is not in the library folder. Put it back and rescan, or delete the song.`
    case 'removed-from-source':
      return `${song.sourceName} no longer includes ${song.title}.`
    default:
      return `${song.sourceName} could not be reached. Its songs return when the site is back.`
  }
}

export function describeProgress(state: { speed: number; loop: { startBar: number; endBar: number } | null }): string {
  const { speed, loop } = state
  if (!loop) return `Continue at ${speed}%`
  const bars = loop.startBar === loop.endBar ? `bar ${loop.startBar + 1}` : `bars ${loop.startBar + 1} to ${loop.endBar + 1}`
  return `Continue from ${bars} at ${speed}%`
}
