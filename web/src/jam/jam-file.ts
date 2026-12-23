import { writeBacking } from './backing.ts'
import { checkJam, type Jam } from './chart.ts'

/** A saved jam is a song anyone can play. Its chart is in a comment on the first line. */
const MARK = '// tabrega-jam:'
const VERSION = 1
/** Far more than the longest chart takes. */
const MAX_LINE = 20_000

/** The notes of a jam, and what they hashed to when the app wrote them. */
export interface Notes {
  notes: string
  hash: string
}

export type JamFile = (Notes & { jam: Jam; edited: boolean }) | { problem: string }

export const UNREADABLE = { problem: "This jam's chart could not be read. You can still play the file as a song." }

/** FNV-1a. It notices edits, and protects nothing. */
function hashOf(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(16)
}

/** Writes new notes for the chart, unless given notes to keep. */
export function writeJam(jam: Jam, kept?: Notes): string {
  const notes = kept?.notes ?? writeBacking(jam).text
  return `${MARK} ${JSON.stringify({ version: VERSION, hash: kept?.hash ?? hashOf(notes), ...jam })}\n${notes}`
}

/** Returns null for a file that is not a jam. */
export function readJam(text: string): JamFile | null {
  if (!text.startsWith(MARK)) return null
  const end = text.indexOf('\n')
  const line = end < 0 ? text : text.slice(0, end)
  if (line.length > MAX_LINE) return UNREADABLE
  let chart: Record<string, unknown>
  try {
    chart = Object(JSON.parse(line.slice(MARK.length)))
  } catch {
    return UNREADABLE
  }
  const { version, hash } = chart
  const jam = checkJam(chart)
  if (!jam || version !== VERSION || typeof hash !== 'string') return UNREADABLE
  const notes = end < 0 ? '' : text.slice(end + 1).replaceAll('\r\n', '\n')
  return { jam, notes, hash, edited: hashOf(notes) !== hash }
}
