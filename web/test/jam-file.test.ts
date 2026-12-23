import { expect, test } from 'vitest'
import { readJam, writeJam } from '../src/jam/jam-file.ts'
import { BUILT_IN } from '../src/jam/tracks.ts'
import { parseTex } from '../src/player/parse-song.ts'

const blues = BUILT_IN[0]!.jam
const text = writeJam(blues)
const withChart = (change: object) => {
  const [first, ...rest] = text.split('\n')
  const chart = JSON.parse(first!.slice(first!.indexOf('{')))
  return [`// tabrega-jam: ${JSON.stringify({ ...chart, ...change })}`, ...rest].join('\n')
}

test('every built-in track survives saving', () => {
  for (const { jam } of BUILT_IN) {
    const saved = writeJam(jam)
    expect(saved).toMatch(/^\/\/ tabrega-jam: \{.*\}\n/)
    expect(readJam(saved)).toMatchObject({ jam, edited: false })
    expect(parseTex(saved)).toHaveProperty('score')
  }
})

test('notices notes edited by hand', () => {
  expect(readJam(text.replace('\\tempo 80', '\\tempo 81'))).toMatchObject({ jam: blues, edited: true })
})

test('Windows line breaks are not edits', () => {
  expect(readJam(text.replaceAll('\n', '\r\n'))).toMatchObject({ edited: false })
})

test('another scale keeps edited notes, and that they were edited', () => {
  const file = readJam(text.replace('\\tempo 80', '\\tempo 81'))
  if (!file || 'problem' in file) throw new Error('unreadable')
  const again = readJam(writeJam({ ...blues, scale: 'blues' }, file))
  expect(again).toMatchObject({ jam: { ...blues, scale: 'blues' }, edited: true, notes: file.notes })
  expect(file.notes).toContain('\\tempo 81')
})

test('other songs are not jams', () => {
  for (const other of ['', '\\title "A"\n0.1.4 |', '// my notes\n0.1.4 |']) expect(readJam(other)).toBeNull()
})

test.each([
  ['broken JSON', '// tabrega-jam: {\n0.1.4 |'],
  ['nothing', '// tabrega-jam:'],
  ['null', '// tabrega-jam: null\n'],
  ['a later version', withChart({ version: 2 })],
  ['too many bars', withChart({ bars: Array(65).fill(['A7']) })],
  ['markup for a chord', withChart({ bars: [['<img src=x>']] })],
  ['no hash', withChart({ hash: 7 })],
  ['a huge line', `// tabrega-jam: ${'a'.repeat(1_000_000)}`],
])('says so when a chart holds %s', (_, content) => {
  expect(readJam(content)).toEqual({ problem: "This jam's chart could not be read. You can still play the file as a song." })
})
