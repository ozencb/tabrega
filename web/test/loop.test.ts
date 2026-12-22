import { describe, expect, it } from 'vitest'
import { stepSpeed, withEnd, withStart } from '../src/player/loop.ts'

describe('setting the ends of a loop', () => {
  it('starts with the rest of the song, or everything up to here', () => {
    expect(withStart(null, 3, 9)).toEqual({ startBar: 3, endBar: 9 })
    expect(withEnd(null, 3)).toEqual({ startBar: 0, endBar: 3 })
  })

  it('moves one end and keeps the other', () => {
    expect(withStart({ startBar: 1, endBar: 5 }, 3, 9)).toEqual({ startBar: 3, endBar: 5 })
    expect(withEnd({ startBar: 1, endBar: 5 }, 3)).toEqual({ startBar: 1, endBar: 3 })
  })

  it('opens the other end again when the two would cross', () => {
    expect(withStart({ startBar: 1, endBar: 2 }, 4, 9)).toEqual({ startBar: 4, endBar: 9 })
    expect(withEnd({ startBar: 2, endBar: 5 }, 1)).toEqual({ startBar: 0, endBar: 1 })
  })
})

it('steps the speed by five, within what can be played', () => {
  expect(stepSpeed(100, -1)).toBe(95)
  expect(stepSpeed(100, 1)).toBe(105)
  expect(stepSpeed(25, -1)).toBe(25)
  expect(stepSpeed(150, 1)).toBe(150)
})
