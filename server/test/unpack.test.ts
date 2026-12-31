import { expect, test } from 'vitest'
import { checkImport, TooLargeError } from '../src/unpack.ts'
import { gp, gpx, mxl, zip } from './archives.ts'
import { fixture, text } from './helpers.ts'

const song = new TextDecoder().decode(fixture('ode-to-joy.atex'))
const xml = fixture('ode-to-joy.musicxml')

test.each([
  ['.gp', gp(song)],
  ['.gpx', gpx(song)],
  ['.gpx', gpx(song, true)],
  ['.mxl', mxl(xml)],
  ['.musicxml', xml],
])('accepts %s', (ext, bytes) => {
  expect(checkImport(ext, bytes)).not.toBeNull()
})

test('unpacks Guitar Pro 6 files', () => {
  expect(Buffer.from(checkImport('.gpx', gpx(song, true))!).equals(gpx(song))).toBe(true)
})

test('follows references to earlier bytes in Guitar Pro 6 files', () => {
  // "BCFS" as literals, then 4 bytes from 4 back.
  const literal = (run: string) => `0${run.length & 1}${run.length >> 1}` + [...run].map(c => c.charCodeAt(0).toString(2).padStart(8, '0')).join('')
  const bits = `${literal('BCF')}${literal('S')}1` + '0011' + '001' + '001'
  const packed = bits.match(/.{1,8}/g)!.map(byte => parseInt(byte.padEnd(8, '0'), 2))
  const bytes = new Uint8Array([...text('BCFZ'), 8, 0, 0, 0, ...packed])
  expect(new TextDecoder().decode(checkImport('.gpx', bytes)!)).toBe('BCFSBCFS')
})

test.each([
  ['.gp', mxl(xml)],
  ['.mxl', gp(song)],
  ['.gpx', gp(song)],
  ['.gp5', xml],
  ['.musicxml', gp(song)],
  ['.gp', text('x')],
  ['.gpx', text('BCFZ')],
])('refuses other content named %s', (ext, bytes) => {
  expect(checkImport(ext, bytes)).toBeNull()
})

test.each(['.gp3', '.gp4', '.gp5'])('recognizes older Guitar Pro files named %s', ext => {
  expect(checkImport(ext, text('\x18FICHIER GUITAR PRO v5.00'))).not.toBeNull()
})

test('limits the total, not only each entry', () => {
  const files = zip([['META-INF/container.xml', new Uint8Array(600)], ['a', new Uint8Array(600)]])
  expect(() => checkImport('.mxl', files, { bytes: 1000, entries: 10 })).toThrow(TooLargeError)
})

test('does not trust declared sizes', () => {
  const file = zip([['META-INF/container.xml', new Uint8Array(5000)]])
  new DataView(file.buffer).setUint32(22, 1, true)
  expect(() => checkImport('.mxl', file, { bytes: 1000, entries: 10 })).toThrow(TooLargeError)
})

test('limits the number of entries', () => {
  const files = zip(Array.from({ length: 11 }, (_, i) => [`${i}`, new Uint8Array(1)]))
  expect(() => checkImport('.mxl', files, { bytes: 1000, entries: 10 })).toThrow(TooLargeError)
})

test.each([false, true])('limits what a Guitar Pro 6 file unpacks to (packed: %s)', packed => {
  expect(() => checkImport('.gpx', gpx(song, packed), { bytes: 1000, entries: 10 })).toThrow(TooLargeError)
})

test('refuses a cut-off archive', () => {
  expect(checkImport('.gp', gp(song).slice(0, 200))).toBeNull()
})
