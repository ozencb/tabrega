import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCollection } from '@tabrega/shared/collection'
import { describe, expect, test } from 'vitest'
import { parseSong } from '../../web/src/player/parse-song.ts'

const root = fileURLToPath(new URL('../../collections/', import.meta.url))

const FREE = ['CC0-1.0', 'CC-BY-SA-4.0']

describe.each(['songs', 'exercises'])('collections/%s', name => {
  const folder = join(root, name)
  const files = readdirSync(folder).filter(file => file.endsWith('.atex'))
  const { collection, skipped } = parseCollection(JSON.parse(readFileSync(join(folder, 'collection.json'), 'utf8')))

  test('the index lists every file, each with a free license', () => {
    expect(skipped).toBe(0)
    expect(collection.songs.map(song => song.path)).toEqual(files.sort())
    expect(collection.songs.filter(song => !FREE.includes(song.license ?? ''))).toEqual([])
  })

  test.each(files)('%s has no mistakes and every bar is full', file => {
    const result = parseSong(file, new Uint8Array(readFileSync(join(folder, file))))
    if ('errors' in result) throw new Error(JSON.stringify(result.errors))
    const { score } = result
    expect(collection.songs.find(song => song.path === file)?.title).toBe(score.title)
    for (const track of score.tracks) {
      for (const bar of track.staves[0]!.bars) {
        for (const voice of bar.voices.filter(voice => voice.index === 0 || !voice.isEmpty)) {
          const written = voice.beats.reduce((sum, beat) => sum + beat.displayDuration, 0)
          expect([track.name, bar.index + 1, voice.index, written]).toEqual([track.name, bar.index + 1, voice.index, bar.masterBar.calculateDuration()])
        }
      }
    }
  })
})
