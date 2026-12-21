import { importer, Logger, LogLevel, Settings } from '@coderline/alphatab'
import { isSongText, MAX_FIELD_LENGTH } from '@tabrega/shared/formats'
import { parentPort } from 'node:worker_threads'
import type { Metadata } from './metadata.ts'

Logger.logLevel = LogLevel.None

// alphaTab's MusicXML reader returns non-breaking spaces, which would break search and file names.
const clean = (value: string) => value.slice(0, MAX_FIELD_LENGTH).replace(/\s+/g, ' ').trim()

function read(bytes: Uint8Array): Metadata | null {
  if (!isSongText(bytes)) return null
  try {
    const score = importer.ScoreLoader.loadScoreFromBytes(bytes, new Settings())
    return {
      title: clean(score.title),
      artist: clean(score.artist),
      album: clean(score.album),
      copyright: clean(score.copyright),
    }
  } catch {
    return null
  }
}

parentPort?.on('message', (bytes: Uint8Array) => parentPort?.postMessage(read(bytes)))
