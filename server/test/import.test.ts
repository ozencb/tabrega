import type { Added } from '@tabrega/shared/api'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import type { Conversion } from '../src/convert.ts'
import { importFile } from '../src/library.ts'
import { listSongs } from '../src/songs.ts'
import { gp, mxl } from './archives.ts'
import { fixture, setup, text } from './helpers.ts'

const song = new TextDecoder().decode(fixture('ode-to-joy.atex'))
const xml = fixture('ode-to-joy.musicxml')

async function upload(env: ReturnType<typeof setup>, ...files: [string, Uint8Array][]) {
  const form = new FormData()
  for (const [name, bytes] of files) form.append('files', new File([bytes as Uint8Array<ArrayBuffer>], name))
  const response = await env.call('POST', '/api/songs', form)
  return ((await response.json()) as { results: (Added & { error?: { code: string } })[] }).results
}

test('an uploaded Guitar Pro file becomes an editable alphaTex song', async () => {
  const env = setup()
  const [result] = await upload(env, ['Song.GP', gp(song)])
  expect(result).toMatchObject({
    converted: { lost: [] },
    song: { title: 'Ode to Joy', path: 'Ludwig van Beethoven/Ode to Joy.atex', editable: true },
  })
  expect(readdirSync(join(env.library, 'Ludwig van Beethoven'))).toEqual(['Ode to Joy.atex'])
})

test('a file with no title is named after the file', async () => {
  const [result] = await upload(setup(), ['My riff.gp', gp('0.1.4 |')])
  expect(result!.song).toMatchObject({ title: 'My riff', path: 'Unknown artist/My riff.atex' })
})

test('alphaTex is not reported as converted', async () => {
  const [result] = await upload(setup(), ['a.atex', text(song)])
  expect(result!.converted).toBeUndefined()
})

test.each([
  [{ failed: 'changed' }, 'conversion-changed'],
  [{ failed: 'too-large' }, 'file-too-large'],
  [{ failed: 'unreadable' }, 'unreadable-file'],
  [null, 'conversion-failed'],
  [{ text: 'x'.repeat(10 * 1024 * 1024 + 1), lost: [] }, 'song-too-large'],
] as const)('a conversion that gives %.40o is refused and nothing is saved', async (answer, code) => {
  const env = setup()
  await expect(importFile(env.ctx, { name: 'a.gp', bytes: gp(song) }, async () => answer as Conversion | null)).rejects.toMatchObject({ code })
  expect(listSongs(env.ctx)).toEqual([])
})

test('one bad file does not stop the others', async () => {
  const results = await upload(setup(), ['bad.gp', text('x')], ['good.mxl', mxl(xml)], ['a.pdf', text('x')])
  expect(results.map(result => result.error?.code ?? 'ok')).toEqual(['unreadable-file', 'ok', 'unsupported-format'])
})
