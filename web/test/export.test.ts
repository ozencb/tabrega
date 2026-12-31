import { importer, Settings } from '@coderline/alphatab'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compare } from '../../server/src/convert.ts'
import { toGuitarPro } from '../src/library/guitar-pro.ts'
import { exportName } from '../src/library/export-name.ts'
import { parseSong } from '../src/player/parse-song.ts'

const root = new URL('../../', import.meta.url)
const songs = ['collections/songs', 'collections/exercises', 'fixtures'].flatMap(folder =>
  readdirSync(new URL(`${folder}/`, root))
    .filter(name => name.endsWith('.atex') || name.endsWith('.musicxml'))
    .map(name => `${folder}/${name}`),
)

const scoreOf = (path: string, bytes: Uint8Array) => {
  const parsed = parseSong(path, bytes)
  if ('errors' in parsed) throw new Error(parsed.errors[0]!.message)
  return parsed.score
}

describe('Guitar Pro export', () => {
  it.each(songs)('keeps the notes, rhythm and playing marks of %s', path => {
    const bytes = new Uint8Array(readFileSync(new URL(path, root)))
    const written = toGuitarPro(path, bytes)
    const read = importer.ScoreLoader.loadScoreFromBytes(written, new Settings())
    const original = scoreOf(path, bytes)
    expect(compare(original, read)).toEqual([])
    expect([read.title, read.artist, read.tracks.map(track => track.name)]).toEqual([original.title, original.artist, original.tracks.map(track => track.name)])
  })

  it('refuses a song with mistakes in its text', () => {
    expect(() => toGuitarPro('a.atex', new TextEncoder().encode('\\title "A"\n. nonsense |'))).toThrow()
  })
})

describe('file names for exports', () => {
  const name = (title: string, artist = '') => exportName({ title, artist }, '.gp')

  it('names the artist and the song', () => {
    expect(name('Ode to Joy', 'Beethoven')).toBe('Beethoven - Ode to Joy.gp')
    expect(name('Ode to Joy')).toBe('Ode to Joy.gp')
  })

  it('leaves out what a file system or a disguise could use', () => {
    expect(name('../a/b\\c: "d"?*<>|')).toBe('a b c d.gp')
    expect(name('.hidden\u0000\n')).toBe('hidden.gp')
    expect(name('gp\u202Eexe')).toBe('gp exe.gp')
    expect(name('Über naïve 曲')).toBe('Über naïve 曲.gp')
  })

  it('has a name even without one, and a limit on long ones', () => {
    expect(name(' . / ')).toBe('song.gp')
    expect([...name('🎸'.repeat(500))]).toHaveLength(103)
  })
})
