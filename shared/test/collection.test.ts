import { describe, expect, test } from 'vitest'
import { CollectionError, isSafePath, parseCollection } from '../src/collection.ts'
import { DEFAULT_PLAYER_STATE } from '../src/api.ts'
import { playerStateSchema } from '../src/player-state.ts'
import { importExtension, isSongText, looksLike, songExtension } from '../src/formats.ts'

const song = { path: 'a/b.atex', title: 'B' }
const base = { format: 'tabrega-collection', version: 1, name: 'N', songs: [song] }

describe('parseCollection', () => {
  test('accepts a minimal index and ignores unknown fields', () => {
    expect(parseCollection({ ...base, extra: 1, songs: [{ ...song, extra: 1 }] })).toEqual({ collection: base, skipped: 0 })
  })

  test('names the version it cannot read', () => {
    expect(() => parseCollection({ ...base, version: 2 })).toThrow(/version 2/)
  })

  test.each([{}, null, 'text', { ...base, name: '' }, { ...base, format: 'x' }, { ...base, songs: 'x' }])(
    'rejects a bad index: %j',
    value => {
      expect(() => parseCollection(value)).toThrow(CollectionError)
    },
  )

  test('skips bad songs and duplicate paths, keeps good ones', () => {
    const songs = [song, { path: '../x.atex', title: 'X' }, { path: 'c.pdf', title: 'C' }, { path: 'd.atex' }, { ...song, title: 'Again' }]
    const result = parseCollection({ ...base, songs })
    expect(result.collection.songs).toEqual([song])
    expect(result.skipped).toBe(4)
  })
})

describe('isSafePath', () => {
  test.each(['../a.atex', 'a/../b.atex', '/a.atex', 'a//b.atex', 'a\\b.atex', './a.atex', 'http://x/a.atex', '', 'a\0.atex', 'a\ud800.atex'])(
    'rejects %j',
    path => expect(isSafePath(path)).toBe(false),
  )

  test.each(['a.atex', 'My songs/#1 100%?.atex', 'a/b..c.atex'])('accepts %j', path => expect(isSafePath(path)).toBe(true))
})

test('songExtension knows the supported formats only', () => {
  expect(['A.ATEX', 'b.musicxml', 'c.gp', 'atex', '.atex'].map(songExtension)).toEqual(['.atex', '.musicxml', null, null, null])
})

test('importExtension knows the formats that can be converted', () => {
  expect(['A.GP5', 'b.Mxl', 'c.gp', 'd.atex', '.gp', 'e.pdf'].map(importExtension)).toEqual(['.gp5', '.mxl', '.gp', null, null, null])
})

test('player state limits speed', () => {
  expect(playerStateSchema.safeParse(DEFAULT_PLAYER_STATE).success).toBe(true)
  expect(playerStateSchema.safeParse({ ...DEFAULT_PLAYER_STATE, speed: 500 }).success).toBe(false)
  expect(playerStateSchema.safeParse({ ...DEFAULT_PLAYER_STATE, loop: { startBar: 3, endBar: 2 } }).success).toBe(false)
})

test('isSongText accepts text and refuses archives and binary data', () => {
  const bytes = (value: string) => new TextEncoder().encode(value)
  expect(isSongText(bytes('\\title "Işık"\n0.1.4 |'))).toBe(true)
  expect(isSongText(bytes(''))).toBe(true)
  for (const value of ['PK\x03\x04abc', 'BCFZabcd', 'BCFSabcd', 'ab\0c']) expect([value, isSongText(bytes(value))]).toEqual([value, false])
})

test('looksLike compares content with the extension', () => {
  const bytes = (value: string) => new TextEncoder().encode(value)
  expect(looksLike('.musicxml', bytes('\uFEFF \n<?xml version="1.0"?>'))).toBe(true)
  expect(looksLike('.musicxml', bytes('0.1.4 |'))).toBe(false)
  expect(looksLike('.atex', bytes('0.1.4 |'))).toBe(true)
  expect(looksLike('.atex', bytes('<score/>'))).toBe(false)
  expect(looksLike('.atex', bytes('PK\x03\x04'))).toBe(false)
})
