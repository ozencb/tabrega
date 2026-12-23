import { BASS, BASS_SETUP, DRUM_SETUP, eachNote, GUITAR, GUITAR_TUNING, isLast, nameOf, place, voiceAll, walk, type Style } from '../parts.ts'
import type { Chord } from '../theory.ts'

/** Two swung eighths: the ride's skip, and where the piano answers. */
const skip = (first: string, second: string) => `${first}.4{tu 3 dy mf} ${second}.8{tu 3 dy p}`

function drums(bars: Chord[][], bar: number): string {
  const one = `(KickHit ${bar === 0 ? 'CrashHighHit' : 'RideMiddle'}).4{dy ${bar === 0 ? 'mf' : 'p'}}`
  const two = skip('(RideMiddle PedalHiHatHit)', 'RideMiddle')
  const three = '(KickHit RideMiddle).4{dy p}'
  if (isLast(bars, bar)) return `${one} ${two} ${three} ${Array(3).fill('SnareHit.8{tu 3 dy mf}').join(' ')}`
  const four = skip('(RideMiddle PedalHiHatHit)', bar % 2 ? '(SnareHit RideMiddle)' : 'RideMiddle')
  return `${one} ${two} ${three} ${four}`
}

function piano(chords: Chord[], voicings: number[][], bar: number): string {
  return [0, 1]
    .map(half => {
      const chord = chords[half]
      const notes = place(voicings[half] ?? voicings[0]!, GUITAR)
      const short = eachNote(notes, 'st')
      const name = chord ? ` ${nameOf(chord)}` : ''
      if (bar % 2) return `r.4{tu 3${name}} ${short}.8{tu 3 dy mf} r.4`
      return chord ? `${short}.4{dy mf${name}} r.4{tu 3} ${notes}.8{tu 3 dy mf}` : 'r.2'
    })
    .join(' ')
}

// An electric piano, as alphaTab cannot read the grand piano in the jam sounds.
export const swing: Style = {
  id: 'swing',
  name: 'Jazz swing',
  tempo: 120,
  parts(bars) {
    const voicings = voiceAll(bars, [53, 71])
    return [
      { kind: 'drums', name: 'Drums', setup: `{volume 11}\n${DRUM_SETUP}`, bars: bars.map((_, bar) => drums(bars, bar)) },
      { kind: 'bass', name: 'Bass', setup: `{volume 15}\n\\instrument 32\n${BASS_SETUP}`, bars: bars.map((_, bar) => walk(bars, bar).map(note => `${place([note], BASS)}.4{dy f}`).join(' ')) },
      { kind: 'chords', name: 'Electric piano', setup: `{volume 16}\n\\instrument 4\n${GUITAR_TUNING}`, bars: bars.map((chords, bar) => piano(chords, voicings[bar]!, bar)) },
    ]
  },
}
