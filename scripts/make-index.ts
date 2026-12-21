import { COLLECTION_FORMAT, isSafePath, parseCollection, type Collection, type CollectionSong } from '@tabrega/shared/collection'
import { findFiles, titleFromPath } from '@tabrega/server/library'
import { readMetadata } from '@tabrega/server/metadata'
import { existsSync, statSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

async function readExisting(file: string): Promise<Collection | null> {
  if (!existsSync(file)) return null
  try {
    return parseCollection(JSON.parse(await readFile(file, 'utf8'))).collection
  } catch (error) {
    throw new Error(`${file} exists but could not be read, so it was left alone. Fix it or delete it, then try again. (${(error as Error).message})`)
  }
}

export async function makeIndex(folder: string, name?: string): Promise<{ songs: number; unreadable: string[] }> {
  const root = resolve(folder)
  const file = join(root, 'collection.json')
  const existing = await readExisting(file)
  const kept = new Map(existing?.songs.map(song => [song.path, song]))

  const songs: CollectionSong[] = []
  const { files, unreadable } = await findFiles(root)
  const paths = files.map(found => found.path).filter(isSafePath)
  for (const path of paths.sort()) {
    const meta = await readMetadata(await readFile(join(root, path)))
    if (!meta) unreadable.push(path)
    const { tags, license } = kept.get(path) ?? {}
    songs.push({
      path,
      title: meta?.title || titleFromPath(path),
      ...(meta?.artist && { artist: meta.artist }),
      ...(meta?.album && { album: meta.album }),
      ...(tags && { tags }),
      ...(license && { license }),
    })
  }

  const index: Collection = { format: COLLECTION_FORMAT, version: 1, name: name ?? existing?.name ?? basename(root), songs }
  await writeFile(file, `${JSON.stringify(index, null, 2)}\n`)
  return { songs: songs.length, unreadable }
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { name: { type: 'string' } } })
    const [folder] = positionals
    if (!folder) throw new Error('Usage: npm run make-index -- <folder> [--name "My tabs"]')
    if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`There is no folder at ${resolve(folder)}.`)
    const { songs, unreadable } = await makeIndex(folder, values.name)
    console.log(`Wrote ${join(resolve(folder), 'collection.json')} with ${songs} ${songs === 1 ? 'song' : 'songs'}.`)
    if (unreadable.length) console.log(`These could not be read, so they use their file names as titles:\n  ${unreadable.join('\n  ')}`)
  } catch (error) {
    console.error((error as Error).message)
    process.exitCode = 1
  }
}
