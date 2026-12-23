import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/** MuseScore General 0.2, MIT licensed. Its name holds the version, as browsers keep it for a year. */
const JAM_SOUNDS = {
  url: 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3',
  sha256: '5b85b6c2c61d10b2b91cddd41efcce7b25cd31c8271d511c73afafbef20b6fa3',
  file: fileURLToPath(new URL('../web/public/jam-sounds/musescore-general-0.2.sf3', import.meta.url)),
}

const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** The file is 40 MB, so it is fetched when needed instead of being kept in git. */
export async function getSounds({ url, sha256, file }: typeof JAM_SOUNDS): Promise<'kept' | 'downloaded'> {
  if (existsSync(file) && hashOf(await readFile(file)) === sha256) return 'kept'
  await mkdir(dirname(file), { recursive: true })
  const response = await fetch(url)
  if (!response.ok) throw new Error(`The sound file could not be downloaded: ${url} answered ${response.status}.`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (hashOf(bytes) !== sha256) throw new Error('The sound file is not the expected version.')
  const partial = `${file}.part`
  try {
    await writeFile(partial, bytes)
    await rename(partial, file)
  } finally {
    await rm(partial, { force: true })
  }
  return 'downloaded'
}

if (import.meta.main) {
  try {
    if ((await getSounds(JAM_SOUNDS)) === 'downloaded') console.log('Downloaded the sounds for jams.')
  } catch (error) {
    console.error((error as Error).message)
    process.exitCode = 1
  }
}
