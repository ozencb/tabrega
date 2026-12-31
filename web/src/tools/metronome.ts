import { DRUM_SETUP } from '../jam/parts.ts'

export type Beat = 'accent' | 'normal' | 'silent'
export type Division = 'none' | 'eighths' | 'triplets' | 'sixteenths'

export interface MetronomeSettings {
  bpm: number
  meter: string
  division: Division
  /** One for each beat of the bar. */
  beats: Beat[]
}

export const MIN_BPM = 30
export const MAX_BPM = 300
/** The tempo the bar is written in. Others are reached by playing it faster or slower. */
export const BASE_BPM = 120

export const METERS: { name: string; beats: number; eighths: boolean }[] = [
  { name: '2/4', beats: 2, eighths: false },
  { name: '3/4', beats: 3, eighths: false },
  { name: '4/4', beats: 4, eighths: false },
  { name: '5/4', beats: 5, eighths: false },
  { name: '6/8', beats: 6, eighths: true },
  { name: '7/8', beats: 7, eighths: true },
  { name: '9/8', beats: 9, eighths: true },
  { name: '12/8', beats: 12, eighths: true },
]

export const DIVISIONS: { id: Division; name: string; parts: number }[] = [
  { id: 'none', name: 'None', parts: 1 },
  { id: 'eighths', name: 'Eighths', parts: 2 },
  { id: 'triplets', name: 'Triplets', parts: 3 },
  { id: 'sixteenths', name: 'Sixteenths', parts: 4 },
]

export const DEFAULT_METRONOME: MetronomeSettings = { bpm: 120, meter: '4/4', division: 'none', beats: ['accent', 'normal', 'normal', 'normal'] }

const meterOf = (name: string) => METERS.find(meter => meter.name === name)

export const divisionsFor = (meter: string): Division[] => (meterOf(meter)?.eighths ? ['none', 'sixteenths'] : DIVISIONS.map(({ id }) => id))

/** Accents start over, as those of another meter mean nothing here. */
export function withMeter(settings: MetronomeSettings, name: string): MetronomeSettings {
  const { beats, eighths } = meterOf(name)!
  const group = eighths && beats % 3 === 0 ? 3 : beats
  return {
    ...settings,
    meter: name,
    division: divisionsFor(name).includes(settings.division) ? settings.division : 'none',
    beats: Array.from({ length: beats }, (_, index) => (index % group === 0 ? 'accent' : 'normal')),
  }
}

const BEATS: Beat[] = ['accent', 'normal', 'silent']
export const nextBeat = (beat: Beat): Beat => BEATS[(BEATS.indexOf(beat) + 1) % BEATS.length]!

export const clampBpm = (bpm: number): number => Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm)))

export function readMetronome(stored: string | null): MetronomeSettings {
  try {
    const { bpm, meter, division, beats } = JSON.parse(stored ?? '{}') as MetronomeSettings
    const fits = Number.isFinite(bpm) && divisionsFor(meter).includes(division) && beats.length === meterOf(meter)?.beats && beats.every(beat => BEATS.includes(beat))
    if (fits) return { bpm: clampBpm(bpm), meter, division, beats }
  } catch {
    // Unreadable settings are the same as none.
  }
  return DEFAULT_METRONOME
}

/** One bar in alphaTex. Each beat is written as a quarter, also in meters that count eighths. */
export function barTex({ meter, division, beats }: MetronomeSettings): string {
  const parts = meterOf(meter)?.eighths && division === 'sixteenths' ? 2 : DIVISIONS.find(({ id }) => id === division)!.parts
  const length = parts === 3 ? 8 : 4 * parts
  const tuplet = parts === 3 ? 'tu 3 ' : ''
  const sound = (beat: Beat, part: number) => {
    if (beat === 'silent') return `r.${length}${tuplet && '{tu 3}'}`
    const [note, dynamics] = part > 0 ? ['MetronomeHit', 'pp'] : beat === 'accent' ? ['MetronomeBell', 'fff'] : ['MetronomeHit', 'f']
    return `${note}.${length}{${tuplet}dy ${dynamics}}`
  }
  const notes = beats.flatMap(beat => Array.from({ length: parts }, (_, part) => sound(beat, part)))
  return `\\tempo ${BASE_BPM}\n${DRUM_SETUP}\n\\ts ${beats.length} 4\n${notes.join(' ')} |`
}

const TAPS = 8
/** Longer than a beat at the slowest tempo, as taps are never quite even. */
const PAUSE_MS = 2500

/** Finds a tempo from the last few taps. A pause starts over. */
export class TapTempo {
  private taps: number[] = []

  tap(now: number): number | null {
    if (now - (this.taps.at(-1) ?? now) > PAUSE_MS) this.taps = []
    this.taps = [...this.taps, now].slice(-TAPS)
    if (this.taps.length < 2) return null
    return clampBpm((60_000 * (this.taps.length - 1)) / (now - this.taps[0]!))
  }
}
