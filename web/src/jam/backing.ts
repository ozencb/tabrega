import { resolveBars, type Jam, type StyleId } from './chart.ts'
import type { PartKind, Style } from './parts.ts'
import { metal } from './styles/metal.ts'
import { rock } from './styles/rock.ts'
import { shuffle } from './styles/shuffle.ts'
import { swing } from './styles/swing.ts'

export const STYLES: Record<StyleId, Style> = { shuffle, rock, metal, swing }

/** Saved jams are filed under their artist, so this is also their folder in the library. */
export const JAM_ARTIST = 'Jams'

/** Writes the band for a chart. The same chart always gives the same text. */
export function writeBacking(jam: Jam): { text: string; kinds: PartKind[] } {
  const parts = STYLES[jam.style].parts(resolveBars(jam), jam.key)
  const tracks = parts.map(({ name, setup, bars }) => `\\track "${name}" ${setup}\n${bars.join(' |\n')} |\n`)
  // alphaTex cannot read these, and a title from someone else's file may have them.
  const title = jam.title.replace(/\p{Cc}+/gu, ' ')
  const head = `\\title ${JSON.stringify(title)}\n\\artist ${JSON.stringify(JAM_ARTIST)}\n\\tempo ${jam.tempo}\n`
  return { text: `${head}\n${tracks.join('\n')}`, kinds: parts.map(({ kind }) => kind) }
}
