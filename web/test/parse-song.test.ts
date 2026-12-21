import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { parseSong, parseTex } from '../src/player/parse-song.ts'

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../fixtures/${name}`, import.meta.url)))

test('reads both formats', () => {
  for (const [name, bars] of [['ode-to-joy.atex', 16], ['ode-to-joy.musicxml', 2]] as const) {
    const result = parseSong(name, fixture(name))
    expect('score' in result && [result.score.title.replace(/\s/g, ' '), result.score.masterBars.length]).toEqual(['Ode to Joy', bars])
  }
})

test('says where alphaTex mistakes are', () => {
  expect(parseTex('\\title "A"\n0.1.4 0.9.4 |')).toEqual({
    errors: [{ line: 2, column: 9, message: 'Note string is out of range. Available range: 1-6' }],
  })
})

test('always explains a file it cannot read', () => {
  expect(parseTex('hello world')).toMatchObject({
    errors: [{ line: 1, column: 1, message: '"hello" is not a note. Write fret.string.duration, like 3.1.4.' }, { line: 1, column: 7 }],
  })
  for (const content of ['<nope', '<html></html>', 'PK\x03\x04']) {
    expect(parseSong('a.musicxml', new TextEncoder().encode(content))).toMatchObject({ errors: [{ message: 'This file could not be read as MusicXML.' }] })
  }
})

test('warnings are not errors', () => {
  expect(parseTex('\\tuning E4 B3 G3 D3 A2 E2\n0.1.4 |')).toHaveProperty('score')
})
