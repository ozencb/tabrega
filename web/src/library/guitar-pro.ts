import { exporter, Settings } from '@coderline/alphatab'
import { parseSong } from '../player/parse-song.ts'

/** A Guitar Pro 7 file made from a song file. */
export function toGuitarPro(path: string, bytes: Uint8Array): Uint8Array {
  const parsed = parseSong(path, bytes)
  if ('errors' in parsed) throw new Error(parsed.errors[0]!.message)
  return new exporter.Gp7Exporter().export(parsed.score, new Settings())
}
