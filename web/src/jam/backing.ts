import { resolveBars, type Jam, type StyleId } from './chart.ts'
import type { PartKind, Style } from './parts.ts'
import { shuffle } from './styles/shuffle.ts'

export const STYLES: Partial<Record<StyleId, Style>> = { shuffle }

/** Saved jams are filed under their artist, so this is also their folder in the library. */
export const JAM_ARTIST = 'Jams'

/** Writes the band for a chart. The same chart always gives the same text. */
export function writeBacking(jam: Jam): { text: string; kinds: PartKind[] } {
  const parts = STYLES[jam.style]!.parts(resolveBars(jam), jam.key)
  const tracks = parts.map(({ name, setup, bars }) => `\\track "${name}" ${setup}\n${bars.join(' |\n')} |\n`)
  const head = `\\title ${JSON.stringify(jam.title)}\n\\artist ${JSON.stringify(JAM_ARTIST)}\n\\tempo ${jam.tempo}\n`
  return { text: `${head}\n${tracks.join('\n')}`, kinds: parts.map(({ kind }) => kind) }
}
