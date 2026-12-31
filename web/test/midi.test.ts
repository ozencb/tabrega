import { expect, test } from 'vitest'
import { HeldNotes } from '../src/tools/midi.ts'

const bytes = (...data: number[]) => Uint8Array.from(data)

test('gives the held notes when a key goes down, and nothing when one goes up', () => {
  const held = new HeldNotes()
  expect(held.message('a', bytes(0x90, 64, 80))).toEqual([64])
  expect(held.message('a', bytes(0x90, 60, 80))).toEqual([60, 64])
  expect(held.message('b', bytes(0x95, 55, 1))).toEqual([55, 60, 64])
  expect(held.message('a', bytes(0x80, 64, 0))).toBeNull()
  expect(held.message('a', bytes(0x90, 67, 80))).toEqual([55, 60, 67])
  expect(held.message('b', bytes(0x95, 55, 0))).toBeNull()
  expect(held.message('a', bytes(0x90, 72, 80))).toEqual([60, 67, 72])
})

test('says which key went down', () => {
  const held = new HeldNotes()
  expect(held.pressed).toBeNull()
  held.message('a', bytes(0x90, 64, 80))
  held.message('a', bytes(0x90, 60, 80))
  expect(held.pressed).toBe(60)
  held.message('a', bytes(0x80, 60, 0))
  held.message('a', bytes(0x90, 67, 0))
  expect(held.pressed).toBe(60)
})

test('leaves other messages alone', () => {
  const held = new HeldNotes()
  for (const other of [[0xf8], [0xfe], [0xb0, 64, 127], [0xe0, 0, 64], [0xd0, 90], [0x90], []]) expect(held.message('a', bytes(...other)), other.join()).toBeNull()
  expect(held.message('a', bytes(0x90, 60, 80))).toEqual([60])
})

test('forgets only the keys of a keyboard that is gone', () => {
  const held = new HeldNotes()
  held.message('a', bytes(0x90, 60, 80))
  held.message('b', bytes(0x90, 60, 80))
  held.message('b', bytes(0x90, 64, 80))
  held.drop('a')
  expect(held.message('b', bytes(0x90, 67, 80))).toEqual([60, 64, 67])
  held.drop('b')
  expect(held.message('a', bytes(0x90, 48, 80))).toEqual([48])
})
