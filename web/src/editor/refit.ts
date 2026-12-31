/** Finds strings and frets for notes whose pitch or tuning changed. It looks for hand positions close to the ones there were. */

export interface FitNote {
  /** The MIDI note to play, or null for a dead note, which has none. */
  pitch: number | null
  /** Where it was, counting strings from 1, the highest. */
  string: number
  fret: number
  /** Notes with the same number must share a string, as ties, hammer-ons and slides do. */
  chain: number
  /** The only strings it can be on, if not every string will do. */
  only?: number[]
}

export interface FitBeat {
  notes: FitNote[]
  start: number
  end: number
}

export interface Place {
  string: number
  /** Null for a dead note. */
  fret: number | null
}

export type Fitted = { places: Place[][] } | { beat: number; reason: 'low' | 'high' | 'chord' }

interface Sounding extends Place {
  start: number
  end: number
}

interface Option {
  places: Place[]
  cost: number
  /** The lowest fret pressed, or null when nothing is. */
  hand: number | null
}

interface Path {
  cost: number
  hand: number | null
  /** The string of every chain that goes on after this beat. */
  held: Map<number, number>
  places: Place[]
  before: Path | null
}

export const LAST_FRET = 24
const REACH = 4
const MOST_OPTIONS = 40
const MOST_PATHS = 40

const STRETCH = 4
const NEW_STRING = 1
const HIGH_FRET = 0.5
const MOVE = 0.3
const SAME_STRING_TWICE = 20

const pressed = (places: Place[]) => places.flatMap(place => place.fret || [])
const spread = (frets: number[]) => (frets.length ? Math.max(...frets) - Math.min(...frets) : 0)

/** `strings` are the MIDI notes of the open strings, the highest first. `voices` share them, so later voices keep clear of earlier ones. */
export function refit(voices: FitBeat[][], strings: number[]): ({ places: Place[][] } | { voice: number; beat: number; reason: 'low' | 'high' | 'chord' })[] {
  const sounding: Sounding[] = []
  return voices.map((beats, voice) => {
    const fitted = refitVoice(beats, strings, sounding)
    if ('reason' in fitted) return { voice, ...fitted }
    beats.forEach(({ start, end }, index) => sounding.push(...fitted.places[index]!.map(place => ({ ...place, start, end }))))
    return fitted
  })
}

function refitVoice(beats: FitBeat[], strings: number[], others: Sounding[]): Fitted {
  const last = Math.max(LAST_FRET, ...beats.flatMap(beat => beat.notes.map(note => note.fret)))
  const chains = new Map<number, { strings: number[]; end: number }>()
  for (const [index, beat] of beats.entries()) {
    for (const { pitch, chain, only } of beat.notes) {
      const fits = strings.flatMap((open, i) => (pitch === null || (pitch >= open && pitch <= open + last) ? i + 1 : []))
      const known = chains.get(chain)?.strings ?? fits
      const both = known.filter(string => fits.includes(string) && (only?.includes(string) ?? true))
      if (!both.length) {
        const low = pitch !== null && pitch < Math.min(...strings)
        const high = pitch !== null && pitch > Math.max(...strings) + last
        return { beat: index, reason: low ? 'low' : high ? 'high' : 'chord' }
      }
      chains.set(chain, { strings: both, end: index })
    }
  }

  let paths: Path[] = [{ cost: 0, hand: null, held: new Map(), places: [], before: null }]
  let nextOther = 0
  let near: Sounding[] = []
  const later = [...others].sort((a, b) => a.start - b.start)
  for (const [index, beat] of beats.entries()) {
    while (nextOther < later.length && later[nextOther]!.start < beat.end) near.push(later[nextOther++]!)
    near = near.filter(other => other.end > beat.start)
    const options = optionsFor(beat, strings, chains, near)
    const next = new Map<string, Path>()
    for (const path of paths) {
      for (const { places, cost, hand } of options) {
        const breaksChain = beat.notes.some(({ chain }, i) =>
          [...path.held].some(([other, string]) => (other === chain) !== (string === places[i]!.string)),
        )
        if (breaksChain) continue
        const moved = path.hand !== null && hand !== null ? Math.max(0, Math.abs(hand - path.hand) - 2) * MOVE : 0
        const held = new Map([...path.held].filter(([chain]) => chains.get(chain)!.end > index))
        beat.notes.forEach(({ chain }, i) => chains.get(chain)!.end > index && held.set(chain, places[i]!.string))
        const found: Path = { cost: path.cost + cost + moved, hand: hand ?? path.hand, held, places, before: path }
        const key = `${found.hand}|${[...held].join('|')}`
        const known = next.get(key)
        if (!known || found.cost < known.cost) next.set(key, found)
      }
    }
    if (!next.size) return { beat: index, reason: 'chord' }
    paths = [...next.values()].sort((a, b) => a.cost - b.cost).slice(0, MOST_PATHS)
  }

  const places: Place[][] = []
  for (let path: Path | null = paths[0]!; path?.before; path = path.before) places.unshift(path.places)
  return { places }
}

function optionsFor(beat: FitBeat, strings: number[], chains: Map<number, { strings: number[] }>, near: Sounding[]): Option[] {
  const { notes } = beat
  const old = notes.flatMap(note => (note.pitch === null ? [] : note.fret || []))
  const reach = Math.max(REACH, spread(old))
  const highest = Math.max(15, ...old)
  const nearFrets = pressed(near)
  const options: Option[] = []

  const add = (places: Place[]) => {
    if (places.length < notes.length) {
      const note = notes[places.length]!
      for (const string of chains.get(note.chain)!.strings) {
        if (places.some(place => place.string === string)) continue
        add([...places, { string, fret: note.pitch === null ? null : note.pitch - strings[string - 1]! }])
      }
      return
    }
    const frets = pressed(places)
    const cost =
      Math.max(0, spread([...frets, ...(frets.length ? nearFrets : [])]) - reach) * STRETCH +
      places.filter((place, i) => place.string !== notes[i]!.string).length * NEW_STRING +
      Math.max(0, Math.max(0, ...frets) - highest) * HIGH_FRET +
      places.filter(place => near.some(other => other.string === place.string)).length * SAME_STRING_TWICE
    options.push({ places, cost, hand: frets.length ? Math.min(...frets) : null })
  }
  add([])
  return options.sort((a, b) => a.cost - b.cost).slice(0, MOST_OPTIONS)
}

/** Whether a chord is a wider stretch than a hand easily makes, and than it was. */
export const isStretch = (places: Place[], notes: FitNote[]): boolean =>
  spread(pressed(places)) > Math.max(REACH, spread(notes.flatMap(note => (note.pitch === null ? [] : note.fret || []))))
