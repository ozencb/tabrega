import { importer, Logger, LogLevel, Settings, type model } from '@coderline/alphatab'
import { looksLike, songExtension } from '@tabrega/shared/formats'

Logger.logLevel = LogLevel.Error

/** One-based, as shown in the editor. */
export interface TextError {
  line: number
  column: number
  message: string
}

export type ParsedSong = { score: model.Score } | { errors: TextError[] }

/** alphaTab answers an unknown word with a list of every drum sound it knows. */
function readable(message: string): string {
  const word = /^Unexpected percussion articulation value '(.*?)'/.exec(message)?.[1]
  if (word !== undefined) return `"${word}" is not a note. Write fret.string.duration, like 3.1.4.`
  return message.length > 200 ? `${message.slice(0, 200)}…` : message
}

const only = (message: string): ParsedSong => ({ errors: [{ line: 1, column: 1, message }] })

export function parseTex(text: string): ParsedSong {
  const reader = new importer.AlphaTexImporter()
  try {
    reader.initFromString(text, new Settings())
    return { score: reader.readScore() }
  } catch {
    const found = [reader.lexerDiagnostics, reader.parserDiagnostics, reader.semanticDiagnostics]
      .flatMap(diagnostics => [...(diagnostics ?? [])])
      .filter(item => item.severity === importer.alphaTex.AlphaTexDiagnosticsSeverity.Error)
      .map(item => ({ line: item.start?.line ?? 1, column: item.start?.col ?? 1, message: readable(item.message) }))
      .sort((a, b) => a.line - b.line || a.column - b.column)
    return found.length ? { errors: found } : only("This isn't valid alphaTex.")
  }
}

export function parseSong(path: string, bytes: Uint8Array): ParsedSong {
  if (songExtension(path) !== '.musicxml') return parseTex(new TextDecoder().decode(bytes))
  const failed = only('This file could not be read as MusicXML.')
  if (!looksLike('.musicxml', bytes)) return failed
  try {
    const score = importer.ScoreLoader.loadScoreFromBytes(bytes, new Settings())
    return score.masterBars.length ? { score } : failed
  } catch {
    return failed
  }
}
