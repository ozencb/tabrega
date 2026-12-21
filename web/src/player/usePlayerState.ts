import { useQueryClient } from '@tanstack/react-query'
import { DEFAULT_PLAYER_STATE, type PlayerState } from '@tabrega/shared/api'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api.ts'

const SAVE_DELAY_MS = 500

/** Drops parts of a saved state that no longer fit the song. */
export function fitState(saved: PlayerState | null, song: { bars: number; tracks: number }): PlayerState {
  const state = { ...DEFAULT_PLAYER_STATE, ...saved }
  return {
    ...state,
    loop: state.loop && state.loop.endBar < song.bars ? state.loop : null,
    shownTrack: state.shownTrack < song.tracks ? state.shownTrack : 0,
    tracks: Array.from({ length: song.tracks }, (_, index) => state.tracks[index] ?? { mute: false, solo: false, volume: 100 }),
  }
}

/** Keeps practice settings and saves them shortly after each change, and on leaving. */
export function usePlayerState(songId: number, initial: PlayerState) {
  const client = useQueryClient()
  const [state, setState] = useState(initial)
  const unsaved = useRef<PlayerState | null>(initial)

  const save = useCallback(() => {
    const next = unsaved.current
    if (!next) return
    unsaved.current = null
    api.setPlayerState(songId, next).then(
      () => {
        client.setQueryData<{ state: PlayerState | null }>(['song', songId], data => data && { ...data, state: next })
        return client.invalidateQueries({ queryKey: ['last-played'] })
      },
      () => {}, // Practice settings are not worth interrupting practice for.
    )
  }, [client, songId])

  // Opening a song counts as playing it, so it is saved right away for the continue strip.
  useEffect(() => {
    save()
    addEventListener('pagehide', save)
    return () => {
      removeEventListener('pagehide', save)
      save()
    }
  }, [save])

  useEffect(() => {
    const timer = setTimeout(save, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [state, save])

  const change = useCallback((part: Partial<PlayerState>) => {
    setState(current => {
      const next = { ...current, ...part }
      unsaved.current = next
      return next
    })
  }, [])

  return [state, change] as const
}
