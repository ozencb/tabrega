import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCollection } from '@tabrega/shared/collection'
import { expect, test } from 'vitest'
import { makeIndex } from '../make-index.ts'

const fixtures = fileURLToPath(new URL('../../fixtures/', import.meta.url))

function folder() {
  const dir = join(mkdtempSync(join(tmpdir(), 'tabrega-index-')), "Bob's tabs")
  mkdirSync(join(dir, 'classical'), { recursive: true })
  mkdirSync(join(dir, '.git'))
  copyFileSync(join(fixtures, 'ode-to-joy.atex'), join(dir, 'classical/ode.atex'))
  copyFileSync(join(fixtures, 'ode-to-joy.musicxml'), join(dir, 'a.musicxml'))
  copyFileSync(join(fixtures, 'ode-to-joy.atex'), join(dir, '.git/hidden.atex'))
  symlinkSync(join(dir, 'a.musicxml'), join(dir, 'link.musicxml'))
  writeFileSync(join(dir, 'broken.atex'), '0.9.4 |')
  const read = () => JSON.parse(readFileSync(join(dir, 'collection.json'), 'utf8'))
  const write = (value: unknown) => writeFileSync(join(dir, 'collection.json'), typeof value === 'string' ? value : JSON.stringify(value))
  return { dir, read, write }
}

test('indexes every song under the folder, sorted by path', async () => {
  const { dir, read } = folder()
  expect(await makeIndex(dir)).toEqual({ songs: 3, unreadable: ['broken.atex'] })
  expect(read()).toEqual({
    format: 'tabrega-collection',
    version: 1,
    name: "Bob's tabs",
    songs: [
      { path: 'a.musicxml', title: 'Ode to Joy', artist: 'Ludwig van Beethoven' },
      { path: 'broken.atex', title: 'broken' },
      { path: 'classical/ode.atex', title: 'Ode to Joy', artist: 'Ludwig van Beethoven', album: 'Symphony No. 9' },
    ],
  })
  expect(parseCollection(read()).skipped).toBe(0)
})

test('running again keeps the name, tags and licenses added by hand', async () => {
  const { dir, read, write } = folder()
  await makeIndex(dir, 'First name')
  const edited = read()
  edited.name = 'My name'
  Object.assign(edited.songs[2], { tags: ['classical'], license: 'CC0-1.0', title: 'Stale' })
  write(edited)
  rmSync(join(dir, 'a.musicxml'))
  await makeIndex(dir)
  expect(read()).toMatchObject({ name: 'My name', songs: [{ path: 'broken.atex' }, { title: 'Ode to Joy', tags: ['classical'], license: 'CC0-1.0' }] })
  await makeIndex(dir, 'New name')
  expect(read().name).toBe('New name')
})

test('refuses to replace a collection.json it does not understand', async () => {
  const { dir, write } = folder()
  write('{ "mine": true }')
  await expect(makeIndex(dir)).rejects.toThrow(/collection\.json/)
  expect(readFileSync(join(dir, 'collection.json'), 'utf8')).toBe('{ "mine": true }')
})

test('works as a command and exits', () => {
  const { dir, read } = folder()
  const script = fileURLToPath(new URL('../make-index.ts', import.meta.url))
  const output = execFileSync(process.execPath, [script, dir, '--name', 'CLI'], { encoding: 'utf8', timeout: 10_000 })
  expect(output).toContain('3 songs')
  expect(output).toContain('broken.atex')
  expect(read().name).toBe('CLI')
  expect(() => execFileSync(process.execPath, [script, join(dir, 'nope')], { stdio: 'pipe', timeout: 10_000 })).toThrow(/no folder/i)
})
