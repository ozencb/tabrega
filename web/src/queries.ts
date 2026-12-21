import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { Song } from '@tabrega/shared/api'
import { api } from './api.ts'
import { useToast } from './ui/Toast.tsx'

export const useSongs = (source?: number) => useQuery({ queryKey: ['songs', source ?? 'all'], queryFn: () => api.songs(source) })
export const useSources = () => useQuery({ queryKey: ['sources'], queryFn: api.sources })
export const useSetlists = () => useQuery({ queryKey: ['setlists'], queryFn: api.setlists })
export const useLastPlayed = () => useQuery({ queryKey: ['last-played'], queryFn: api.lastPlayed, staleTime: 0 })

/** Anything that changes songs can also change counts, setlists and the continue strip. */
export const refreshLibrary = (client: QueryClient) =>
  Promise.all(['songs', 'song', 'sources', 'setlists', 'last-played'].map(key => client.invalidateQueries({ queryKey: [key] })))

/** Runs a change, refreshes the library, and shows any failure as a message. */
export function useChange<Input = void, Output = unknown>(change: (input: Input) => Promise<Output>, done?: (output: Output, input: Input) => void) {
  const client = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: change,
    onSuccess: async (output, input) => {
      done?.(output, input)
      await refreshLibrary(client)
    },
    onError: error => toast(error.message),
  })
}

export function useFavorite() {
  const client = useQueryClient()
  const toast = useToast()
  const update = (id: number, favorite: boolean) => {
    client.setQueriesData<Song[]>({ queryKey: ['songs'] }, songs => songs?.map(song => (song.id === id ? { ...song, favorite } : song)))
    client.setQueriesData<{ song: Song }>({ queryKey: ['song', id] }, data => data && { ...data, song: { ...data.song, favorite } })
  }
  return useMutation({
    mutationFn: (song: Song) => api.setFavorite(song.id, !song.favorite),
    onMutate: async song => {
      update(song.id, !song.favorite)
      // A list that is already on its way does not know about this change yet.
      await client.cancelQueries({ queryKey: ['songs'] })
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['songs'] }),
    onError: (error, song) => {
      update(song.id, song.favorite)
      toast(error.message)
    },
  })
}
