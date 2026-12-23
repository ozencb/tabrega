import { Logger, LogLevel } from '@coderline/alphatab'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { writeBacking } from '../src/jam/backing.ts'
import { BUILT_IN } from '../src/jam/tracks.ts'
import { renderTex } from './render.ts'

Logger.logLevel = LogLevel.Error
const file = fileURLToPath(new URL('../public/jam-sounds/musescore-general-0.2.sf3', import.meta.url))

// alphaTab skips some samples in this file, such as the grand piano, and plays them as broken audio.
test.skipIf(!existsSync(file)).each(BUILT_IN)('every part of $slug is heard', ({ jam }) => {
  const sounds = new Uint8Array(readFileSync(file))
  const [head, ...tracks] = writeBacking({ ...jam, bars: jam.bars.slice(0, 4) }).text.split('\\track ')
  const quiet = tracks.filter(track => {
    const samples = renderTex(`${head}\\track ${track}`, sounds)
    const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length
    return !(power > 1e-5)
  })
  expect(quiet.map(track => track.split('"')[1])).toEqual([])
})
