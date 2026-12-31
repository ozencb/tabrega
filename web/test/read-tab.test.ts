import { expect, test } from 'vitest'
import { parseTuning, readTab } from '../src/paste/read-tab.ts'

const STANDARD = ['E4', 'B3', 'G3', 'D3', 'A2', 'E2']
const system = (labels: string, ...lines: string[]) => lines.map((line, index) => `${labels[index]}|${line}|`).join('\n')
const blank = '-----------------'
const only = (line: string) => system('eBGDAE', blank, blank, blank, blank, blank, line.padEnd(17, '-'))
const read = (text: string) => {
  const tab = readTab(text)
  if (!tab) throw new Error('no tab')
  return tab
}
const notes = (line: string) => read(only(line)).bars[0]!.events.flatMap(event => event.notes)
const frets = (line: string) => notes(line).map(note => note.fret)
const marks = (line: string) => notes(line).map(note => note.marks)
const labelled = (...labels: string[]) => labels.map(label => `${label}|--0--|`).join('\n')

test('reads notes, columns and the string', () => {
  const tab = read(only('-0---2---3---5---'))
  expect(tab.bars).toHaveLength(1)
  expect(tab.bars[0]!.width).toBe(17)
  expect(tab.bars[0]!.events.map(event => event.column)).toEqual([1, 5, 9, 13])
  expect(tab.bars[0]!.events.flatMap(event => event.notes).map(note => [note.string, note.fret])).toEqual([[6, 0], [6, 2], [6, 3], [6, 5]])
  expect(tab.ignored).toEqual([])
})

test('reads frets of one and two digits', () => {
  expect(frets('-10--12---')).toEqual([10, 12])
  expect(frets('-24-25-')).toEqual([24, 2, 5])
  expect(frets('-33--')).toEqual([3, 3])
  expect(frets('-000-')).toEqual([0, 0, 0])
})

test('keeps a chord of one and two digits together', () => {
  for (const nine of ['-9----', '--9---']) {
    const { events } = read(system('eBGDAE', '-10---', nine, '------', '------', '------', '------')).bars[0]!
    expect(events.map(event => [event.column, event.notes.map(note => note.fret)])).toEqual([[1, [10, 9]]])
  }
})

test('reads marks', () => {
  expect(marks('-5h7p5-')).toEqual([['hammer'], ['hammer'], []])
  expect(marks('-5/7\\5-')).toEqual([['slide'], ['slide'], []])
  expect(marks('-/7--\\7-')).toEqual([['slideInBelow'], ['slideInAbove']])
  expect(marks('-7/--7\\-')).toEqual([['slideOutUp'], ['slideOutDown']])
  expect(marks('-7~~~-7-')).toEqual([['vibrato'], []])
  expect(marks('-t12-')).toEqual([['tap']])
  expect(marks('-(5)-7-')).toEqual([['ghost'], []])
  expect(frets('-x-X-')).toEqual([null, null])
})

test('reads bends', () => {
  const bends = (line: string) => notes(line).map(note => [note.fret, note.bend])
  expect(bends('-7b9-')).toEqual([[7, { semitones: 2, release: false }]])
  expect(bends('-7b(8)-')).toEqual([[7, { semitones: 1, release: false }]])
  expect(bends('-7b9r7-')).toEqual([[7, { semitones: 2, release: true }]])
  expect(bends('-7b-')).toEqual([[7, { semitones: 2, release: false }]])
  expect(bends('-7b5-')).toEqual([[7, { semitones: 2, release: false }], [5, undefined]])
})

test('joins systems and bars', () => {
  const one = system('eBGDAE', '-0-|-1-', '---|---', '---|---', '---|---', '---|---', '---|---')
  const tab = read(`${one}\n\n${one}`)
  expect(tab.bars.map(bar => bar.events[0]!.notes[0]!.fret)).toEqual([0, 1, 0, 1])
  expect(read(`${one}\n${one}`).bars).toHaveLength(4)
  expect(read(one.replaceAll('|-', '||-')).bars).toHaveLength(2)
  expect(read(one.replaceAll(/\|$/gm, '')).bars).toHaveLength(2)
})

test('matches lines of uneven length bar by bar', () => {
  const tab = read(system('eBGDAE', '-10--|-3-', '-9--|-3-', '----|---', '----|---', '----|---', '----|---'))
  expect(tab.bars[1]!.events).toHaveLength(1)
  expect(tab.bars[1]!.events[0]!.notes).toHaveLength(2)
})

test('names systems it cannot use', () => {
  const good = only('-0-')
  const uneven = system('eBGDAE', '-0-|-1-', '---', '---', '---', '---', '---')
  const bass = system('GDAE', '-0-', '---', '---', '---')
  const tab = read(`${good}\n\n${uneven}\n\n${bass}`)
  expect(tab.bars).toHaveLength(1)
  expect(tab.ignored).toEqual(['Lines 8-13: bar lines do not match', 'Lines 15-18: 4 strings instead of 6'])
})

test('lists what it does not understand, in order', () => {
  const tab = read(`Verse 1\n  PM----|\n${only('-0=-')} x4\nla la la`)
  expect(tab.ignored).toEqual(['Verse 1', 'PM----|', '"=" in line 8', 'x4', 'la la la'])
  expect(read(only('-h7r--')).ignored).toEqual(['"h" in line 6', '"r" in line 6'])
  expect(read(`${only('-0-')}\n-- 2 --`).ignored).toEqual(['-- 2 --'])
  expect(read(system('eBGDAE', ':-0--:', ':----:', ':----:', ':----:', ':----:', ':----:')).ignored).toEqual(['":" in lines 1-6'])
})

test('does not take strumming or counting lines for strings', () => {
  const tab = read(`D--D--U--D--\n${only('-0-')}`)
  expect(tab.tuning).toEqual(STANDARD)
  expect(tab.ignored).toEqual(['D--D--U--D--'])
  expect(read(`1---2---3---4---|\n${only('-0-')}`).ignored).toEqual(['1---2---3---4---|'])
})

test('takes the tuning from the labels', () => {
  const tuning = (...labels: string[]) => read(labelled(...labels)).tuning
  expect(read(Array(6).fill('|--0--|').join('\n')).tuning).toEqual(STANDARD)
  expect(read(Array(4).fill('--0--').join('\n')).tuning).toEqual(['G2', 'D2', 'A1', 'E1'])
  expect(tuning('e', 'B', 'G', 'D', 'A', 'D')).toEqual(['E4', 'B3', 'G3', 'D3', 'A2', 'D2'])
  expect(tuning('Eb', 'Bb', 'Gb', 'Db', 'Ab', 'Eb')).toEqual(['Eb4', 'Bb3', 'Gb3', 'Db3', 'Ab2', 'Eb2'])
  expect(tuning('D', 'A', 'F#', 'D', 'A', 'D')).toEqual(['D4', 'A3', 'F#3', 'D3', 'A2', 'D2'])
  expect(tuning('G', 'D', 'A', 'E')).toEqual(['G2', 'D2', 'A1', 'E1'])
  expect(tuning('A', 'E', 'C', 'G')).toEqual(['A4', 'E4', 'C4', 'G4'])
  expect(tuning('D', 'B', 'G', 'D', 'G')).toEqual(['D4', 'B3', 'G3', 'D3', 'G4'])
  expect(tuning('e', 'B', 'G', 'D', 'A', 'E', 'B')).toEqual([...STANDARD, 'B1'])
  expect(tuning('e', 'B', 'G', 'D', 'A', 'E', 'B', 'F#')).toEqual([...STANDARD, 'B1', 'F#1'])
})

test('turns over a tab with the low string on top', () => {
  const tab = read(system('EADGBe', '-3-', '---', '---', '---', '---', '-0-'))
  expect(tab.tuning).toEqual(STANDARD)
  expect(tab.bars[0]!.events[0]!.notes.map(note => [note.string, note.fret])).toEqual([[1, 0], [6, 3]])
  const uneven = system('EADGBe', '-3-|---', '---', '---', '---', '---', '-0-')
  expect(read(`${uneven}\n\n${only('-0-')}`).ignored).toEqual(['Lines 1-6: bar lines do not match'])
})

test('reads text copied from a web page', () => {
  const plain = `Intro\n\n${only('-0---2---3-')}`
  const copied = plain.replaceAll(/^/gm, '\u00a0').replaceAll('\n', '\r\n').replaceAll('--', '–—').replaceAll('|', '│')
  expect(readTab(copied)).toEqual(readTab(plain))
})

test('says when there is no tab', () => {
  for (const text of ['', 'hello', 'one -- two\nthree -- four', 'e|--0--|\nB|--0--|']) expect(readTab(text)).toBeNull()
})

test('reads a tuning typed by hand, lowest first', () => {
  expect(parseTuning('E A D G B E', 6)).toEqual(STANDARD)
  expect(parseTuning('d a d g b e', 6)).toEqual([...STANDARD.slice(0, 5), 'D2'])
  expect(parseTuning('DADGAD', 6)).toEqual(['D4', 'A3', 'G3', 'D3', 'A2', 'D2'])
  expect(parseTuning('E3 A2 D3 G3 B3 E4', 6)?.at(-1)).toBe('E3')
  for (const wrong of ['E A D', 'H A D G B E', '', 'E A D G B E x']) expect(parseTuning(wrong, 6)).toBeNull()
})

test('never reads a tab as having fewer strings than it shows', () => {
  const rest = ['B|--1----|', 'G|-------|', 'D|-------|', 'A|-------|', 'E|-------|']
  for (const top of ['e|--7B9--|', 'e|--7bfull--|', 'e|--0--1-| 2x - fade', 'e|--0--1-| (play twice - slowly)', 'e|--0--let ring-|', 'e|-0-3-5-7|', '|--0----|']) {
    const tab = read([top, ...rest].join('\n'))
    expect(tab.tuning, top).toEqual(STANDARD)
    expect(tab.bars, top).toHaveLength(1)
    expect(tab.bars[0]!.events.flatMap(event => event.notes).find(note => note.fret === 1 && note.string === 2), top).toBeDefined()
  }
  expect(notes('-7B9-')[0]!.bend).toEqual({ semitones: 2, release: false })
  expect(notes('-7bfull-').map(note => note.bend)).toEqual([{ semitones: 2, release: false }])
})

test('goes by the usual number of strings, not the first', () => {
  const four = system('BGDA', '-0-', '---', '---', '---')
  const tab = read(`${four}\n\n${only('-0-')}\n\n${only('-0-')}`)
  expect(tab.tuning).toEqual(STANDARD)
  expect(tab.bars).toHaveLength(2)
  expect(tab.ignored).toEqual(['Lines 1-4: 4 strings instead of 6'])
})

test('lists repeat counts, endings and words instead of reading them as notes', () => {
  const inside = (line: string) => {
    const tab = read(only(line))
    return [tab.bars.flatMap(bar => bar.events.flatMap(event => event.notes.map(note => note.fret))), tab.ignored]
  }
  expect(inside('-0--0--x4--')).toEqual([[0, 0], ['"x4" in line 6']])
  expect(inside('-0--(2x)--')).toEqual([[0], ['"(2x)" in line 6']])
  expect(inside('1.--0--')).toEqual([[0], ['"1." in line 6']])
  expect(inside('-0--let ring--')).toEqual([[0], ['"let" in line 6', '"ring" in line 6']])
  const open = only('-0-').replaceAll(/\|$/gm, '')
  expect(read(`${open} x4`).ignored).toEqual(['x4'])
  expect(read(`${open} x4`).bars[0]!.events).toHaveLength(1)
})

test('reads bends written as fractions', () => {
  for (const [bend, semitones] of [['1/2', 1], ['(1/2)', 1], ['1/4', 0.5], ['3/4', 1.5]] as const) {
    expect(notes(`-7b${bend}-`)).toEqual([{ string: 6, fret: 7, marks: [], bend: { semitones, release: false } }])
  }
})

test('does not take a counting line above an unlabelled tab for a string', () => {
  const tab = read(` 1--2--3--4--\n${['|--0----|', ...Array(5).fill('|-------|')].join('\n')}`)
  expect(tab.tuning).toEqual(STANDARD)
  expect(tab.ignored).toEqual(['1--2--3--4--'])
  expect(tab.bars[0]!.events[0]!.notes[0]!.string).toBe(1)
})

test('reads other ways to draw lines', () => {
  const plain = only('-0---2-')
  expect(readTab(plain.replaceAll('|', '-|').replaceAll(/\s*-\|$/gm, '|'))).toEqual(readTab(plain))
  expect(readTab(plain.replaceAll('-', '─').replaceAll('|', '┃'))).toEqual(readTab(plain))
  expect(readTab(plain.replaceAll('--', '‐‑'))).toEqual(readTab(plain))
  expect(readTab(plain.replaceAll(/^/gm, '\t'))).toEqual(readTab(plain))
})

test('reads a very long tab without stalling the page', () => {
  const start = performance.now()
  expect(read('e|-\n'.repeat(50_000)).bars).toHaveLength(12_500)
  expect(performance.now() - start).toBeLessThan(1000)
})
