import { BASS, BASS_SETUP, DRUM_SETUP, eachNote, GUITAR, GUITAR_TUNING, isLast, nameOf, place, voiceAll, walk, type Style } from '../parts.ts'
import type { Chord } from '../theory.ts'

/** The first two thirds of a beat, and the last third. */
const long = (notes: string, dynamics = 'mf') => `${notes}.4{tu 3 dy ${dynamics}}`
const short = (notes: string, dynamics = 'p') => `${notes}.8{tu 3 dy ${dynamics}}`

function drums(bars: Chord[][], bar: number): string {
  const backbeat = long('(SnareHit RideMiddle PedalHiHatHit)', 'f')
  const start = long(bar === 0 ? '(KickHit CrashHighHit)' : '(KickHit RideMiddle)', 'f')
  const third = `${long('(KickHit RideMiddle)')} ${short(bar % 2 ? 'RideMiddle' : '(KickHit RideMiddle)')}`
  if (isLast(bars, bar)) {
    return `${start} ${short('RideMiddle')} ${backbeat} ${short('SnareHit')} ${third} SnareHit.8{tu 3 dy mf} SnareHit.8{tu 3 dy mf} SnareHit.8{tu 3 dy f}`
  }
  return `${start} ${short('RideMiddle')} ${backbeat} ${short('RideMiddle')} ${third} ${backbeat} ${short('RideMiddle')}`
}

function bass(bars: Chord[][], bar: number): string {
  const [first, second, third, fourth] = walk(bars, bar).map(note => place([note], BASS)) as [string, string, string, string]
  return `${[first, second, third].map(note => `${note}.4{dy f}`).join(' ')} ${long(fourth)} ${short(fourth)}`
}

function guitar(chords: Chord[], voicings: number[][], bar: number): string {
  const half = (index: number) => {
    const chord = chords[index]
    const notes = place(voicings[index] ?? voicings[0]!, GUITAR)
    const clipped = eachNote(notes, 'st')
    const name = chord ? ` ${nameOf(chord)}` : ''
    if (bar % 2) {
      const tail = index ? `r.8{tu 3} ${short(notes)}` : 'r.4{tu 3}'
      return `r.4{dy mf${name}} ${short(clipped, 'mf')} ${tail}`
    }
    return chord ? `r.4{tu 3${name}} ${short(notes)} ${notes}.4{dy mf}` : 'r.2'
  }
  return `${half(0)} ${half(1)}`
}

const organ = (voicings: number[][]) => voicings.map(notes => `${place(notes, GUITAR)}.${voicings.length > 1 ? 2 : 1}{dy p}`).join(' ')

export const shuffle: Style = {
  id: 'shuffle',
  name: 'Blues shuffle',
  tempo: 80,
  parts(bars) {
    const voicings = voiceAll(bars, [53, 71])
    return [
      { kind: 'drums', name: 'Drums', setup: `{volume 13}\n${DRUM_SETUP}`, bars: bars.map((_, bar) => drums(bars, bar)) },
      { kind: 'bass', name: 'Bass', setup: `{volume 15}\n\\instrument 33\n${BASS_SETUP}`, bars: bars.map((_, bar) => bass(bars, bar)) },
      { kind: 'chords', name: 'Guitar', setup: `{volume 12 balance 11}\n\\instrument 27\n${GUITAR_TUNING}`, bars: bars.map((chords, bar) => guitar(chords, voicings[bar]!, bar)) },
      { kind: 'chords', name: 'Organ', setup: `{volume 13 balance 5}\n\\instrument 16\n${GUITAR_TUNING}`, bars: voicings.map(organ) },
    ]
  },
}
