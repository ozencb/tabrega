import { DEFAULT_PLAYER_STATE, type Setlist, type Song } from '@tabrega/shared/api'
import { expect, test } from 'vitest'
import type { Api } from '../src/api.ts'
import { forVisitor } from '../src/demo.ts'

const songs = [
  { id: 1, title: 'One', favorite: true },
  { id: 2, title: 'Two', favorite: false },
] as Song[]
const prepared: Setlist[] = [{ id: 4, name: 'Warm up', songIds: [1] }]

const server = {
  songs: async () => songs,
  song: async (id: number) => {
    const song = songs.find(song => song.id === id)
    if (!song) throw new Error('This song no longer exists.')
    return { song, state: null }
  },
  setlists: async () => prepared,
} as unknown as Api

function memory(): Storage {
  const items = new Map<string, string>()
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) } as Storage
}

function visit(storage = memory()) {
  return { api: forVisitor(server, () => storage), storage }
}

test('favorites belong to the visitor and survive a reload', async () => {
  const { api, storage } = visit()
  expect(await api.setFavorite(2, true)).toMatchObject({ id: 2, favorite: true })
  await api.setFavorite(1, false)
  const again = visit(storage).api
  expect((await again.songs()).map(song => song.favorite)).toEqual([false, true])
  expect((await again.song(2)).song.favorite).toBe(true)
  expect((await visit().api.songs()).map(song => song.favorite)).toEqual([true, false])
})

test('practice settings are kept, and the last song can be resumed', async () => {
  const { api, storage } = visit()
  expect(await api.lastPlayed()).toBeNull()
  await api.setPlayerState(1, DEFAULT_PLAYER_STATE)
  await api.setPlayerState(2, { ...DEFAULT_PLAYER_STATE, speed: 60 })
  const again = visit(storage).api
  expect((await again.song(2)).state?.speed).toBe(60)
  expect(await again.lastPlayed()).toMatchObject({ song: { id: 2 }, state: { speed: 60 } })
})

test('a last song that is gone is not offered', async () => {
  const { api } = visit()
  await api.setPlayerState(9, DEFAULT_PLAYER_STATE)
  expect(await api.lastPlayed()).toBeNull()
})

test('setlists start from the prepared ones and can all be changed', async () => {
  const { api, storage } = visit()
  const made = await api.createSetlist(' Gig ')
  expect(made).toEqual({ id: 5, name: 'Gig', songIds: [] })
  await api.updateSetlist(made.id, { songIds: [2, 1] })
  await api.updateSetlist(4, { name: 'Zero' })
  const again = visit(storage).api
  expect(await again.setlists()).toEqual([{ id: 5, name: 'Gig', songIds: [2, 1] }, { id: 4, name: 'Zero', songIds: [1] }])
  await again.deleteSetlist(4)
  expect((await again.setlists()).map(list => list.name)).toEqual(['Gig'])
  await expect(again.updateSetlist(4, { name: 'x' })).rejects.toThrow('no longer exists')
  expect(prepared).toEqual([{ id: 4, name: 'Warm up', songIds: [1] }])
})

test('two changes at once are both kept', async () => {
  const { api } = visit()
  const made = await Promise.all([api.createSetlist('A'), api.createSetlist('B')])
  expect(new Set(made.map(list => list.id)).size).toBe(2)
  expect((await api.setlists()).map(list => list.name)).toEqual(['A', 'B', 'Warm up'])
})

test('works without browser storage, and with damaged data in it', async () => {
  const blocked = forVisitor(server, () => {
    throw new Error('blocked')
  })
  await blocked.setFavorite(2, true)
  expect((await blocked.song(2)).song.favorite).toBe(true)
  const damaged = memory()
  damaged.setItem('demo', '{')
  expect(await visit(damaged).api.setlists()).toEqual(prepared)
})
