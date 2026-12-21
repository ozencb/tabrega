import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCollection } from '@tabrega/shared/collection'
import { describe, expect, test } from 'vitest'
import { parseSong } from '../../web/src/player/parse-song.ts'

const root = fileURLToPath(new URL('../../collections/', import.meta.url))

describe.each(['songs', 'exercises'])('collections/%s', name => {
  const folder = join(root, name)
  const files = readdirSync(folder).filter(file => file.endsWith('.atex'))
  const { collection, skipped } = parseCollection(JSON.parse(readFileSync(join(folder, 'collection.json'), 'utf8')))

  test('the index lists every file, each with a free license', () => {
    expect(skipped).toBe(0)
    expect(collection.songs.map(song => song.path)).toEqual(files.sort())
    expect(collection.songs.filter(song => song.license !== 'CC0-1.0')).toEqual([])
  })

  test.each(files)('%s has no mistakes and every bar is full', file => {
    const result = parseSong(file, new Uint8Array(readFileSync(join(folder, file))))
    if ('errors' in result) throw new Error(JSON.stringify(result.errors))
    const { score } = result
    expect(collection.songs.find(song => song.path === file)?.title).toBe(score.title)
    for (const track of score.tracks) {
      for (const bar of track.staves[0]!.bars) {
        const played = bar.voices[0]!.beats.reduce((sum, beat) => sum + beat.playbackDuration, 0)
        expect([track.name, bar.index + 1, played]).toEqual([track.name, bar.index + 1, bar.masterBar.calculateDuration()])
      }
    }
  })
})
