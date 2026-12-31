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

// alphaTab reads these lengths as signed, so it would jump backwards.
test.each([['name', 26], ['extra field', 28]])('refuses a zip whose %s length alphaTab reads as negative', (_what, at) => {
  const file = new Uint8Array(70_000)
  file.set(zip([['META-INF/container.xml', new Uint8Array(1)]]))
  new DataView(file.buffer).setUint16(at, 0xffcc, true)
  const start = 30 + (at === 26 ? 0xffcc : 22 + 0xffcc)
  file.set(zip([['', new Uint8Array(1)]]).subarray(30), start)
  file.set(zip([['META-INF/container.xml', new Uint8Array(1)]]), start + 3)
  expect(checkImport('.mxl', file)).toBeNull()
})

function sectors(count: number, pointers: number[]): Uint8Array {
  const data = Buffer.alloc(4 + 4096 * count)
  data.write('BCFS')
  data.writeInt32LE(2, 4 + 4096)
  data.write('score.gpif', 4 + 4096 + 4)
  pointers.forEach((pointer, i) => data.writeInt32LE(pointer, 4 + 4096 + 148 + 4 * i))
  return new Uint8Array(data)
}

test.each([['negative', [-1]], ['outside the file', [50]], ['without an end', Array<number>(987).fill(1)]])(
  'refuses a Guitar Pro 6 sector list that is %s',
  (_what, pointers) => expect(checkImport('.gpx', sectors(2, pointers))).toBeNull(),
)

test('limits the length of Guitar Pro 6 sector lists', () => {
  const file = sectors(3, Array<number>(500).fill(2))
  expect(checkImport('.gpx', file)).not.toBeNull()
  expect(() => checkImport('.gpx', file, { bytes: 4096 * 100, entries: 10 })).toThrow(TooLargeError)
})

test('refuses negative sizes in Guitar Pro 6 files', () => {
  const file = sectors(3, [2])
  new DataView(file.buffer).setInt32(4 + 4096 + 140, -1, true)
  expect(checkImport('.gpx', file)).toBeNull()
})
