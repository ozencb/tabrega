import type { PlayerState, Setlist, Song } from '@tabrega/shared/api'
import type { Api } from './api.ts'

/** The server marks the pages of a demo, so this is known before anything is drawn. */
export const isDemo = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-demo')

export const NO_SAVING = 'Saving is off in the demo'

const KEY = 'demo'

interface Visit {
  favorites: Record<number, boolean>
  states: Record<number, PlayerState>
  lastSong: number | null
  /** Null until the visitor changes one, as the prepared ones are shown until then. */
  setlists: Setlist[] | null
}

function load(storage: () => Storage): Visit {
  const empty: Visit = { favorites: {}, states: {}, lastSong: null, setlists: null }
  try {
    return { ...empty, ...JSON.parse(storage().getItem(KEY) ?? '{}') }
  } catch {
    return empty
  }
}

/** Keeps what a visitor changes in their own browser tab, on top of what the server has. */
export function forVisitor(server: Api, storage: () => Storage): Api {
  const visit = load(storage)
  const save = () => {
    try {
      storage().setItem(KEY, JSON.stringify(visit))
    } catch {
      // Without storage, changes last until the page is reloaded.
    }
  }
  const own = (song: Song): Song => ({ ...song, favorite: visit.favorites[song.id] ?? song.favorite })
  const song = async (id: number) => ({ song: own((await server.song(id)).song), state: visit.states[id] ?? null })

  async function changeSetlists<T>(change: (lists: Setlist[]) => T): Promise<T> {
    const prepared = visit.setlists ?? (await server.setlists())
    // Another change may have come first while waiting.
    visit.setlists ??= prepared.map(list => ({ ...list }))
    const result = change(visit.setlists)
    visit.setlists.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
    save()
    return result
  }
  function find(lists: Setlist[], id: number): Setlist {
    const list = lists.find(list => list.id === id)
    if (!list) throw new Error('This setlist no longer exists.')
    return list
  }

  return {
    ...server,
    songs: async source => (await server.songs(source)).map(own),
    song,
    setFavorite: async (id, favorite) => {
      visit.favorites[id] = favorite
      save()
      return (await song(id)).song
    },
    setPlayerState: async (id, state) => {
      visit.states[id] = state
      visit.lastSong = id
      save()
    },
    lastPlayed: async () => {
      if (visit.lastSong === null) return null
      const last = await song(visit.lastSong).catch(() => null)
      return last?.state ? { song: last.song, state: last.state } : null
    },
    refreshStale: async () => ({ refreshed: 0 }),
    setlists: async () => structuredClone(visit.setlists ?? (await server.setlists())),
    createSetlist: name =>
      changeSetlists(lists => {
        const list: Setlist = { id: Math.max(0, ...lists.map(({ id }) => id)) + 1, name: name.trim(), songIds: [] }
        lists.push(list)
        return { ...list }
      }),
    updateSetlist: (id, change) => changeSetlists(lists => ({ ...Object.assign(find(lists, id), change) })),
    deleteSetlist: id => changeSetlists(lists => void lists.splice(lists.indexOf(find(lists, id)), 1)),
  }
}
