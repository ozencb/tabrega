import { DEFAULT_PLAYER_STATE, type PlayerState } from '@tabrega/shared/api'
import { expect, test } from 'vitest'
import { fitState } from '../src/player/usePlayerState.ts'

test('a saved state that no longer fits the song is trimmed', () => {
  const saved = { ...DEFAULT_PLAYER_STATE, speed: 75, loop: { startBar: 3, endBar: 9 }, shownTracks: [2, 0], tracks: [{ mute: true, solo: false, volume: 50 }] }
  expect(fitState(saved, { bars: 8, tracks: 2 })).toMatchObject({
    speed: 75,
    loop: null,
    shownTracks: [0],
    tracks: [{ mute: true, solo: false, volume: 50 }, { mute: false, solo: false, volume: 100 }],
  })
  expect(fitState(saved, { bars: 10, tracks: 3 })).toMatchObject({ loop: { startBar: 3, endBar: 9 }, shownTracks: [0, 2] })
  expect(fitState(null, { bars: 1, tracks: 1 })).toMatchObject({ speed: 100, loop: null })
})

test('a state saved with a single shown track keeps it', () => {
  const { shownTracks, ...rest } = DEFAULT_PLAYER_STATE
  const saved = { ...rest, shownTrack: 1 } as unknown as PlayerState
  const state = fitState(saved, { bars: 1, tracks: 2 })
  expect(state.shownTracks).toEqual([1])
  expect(state).not.toHaveProperty('shownTrack')
})
