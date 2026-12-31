import type { Song } from '@tabrega/shared/api'
import { songExtension } from '@tabrega/shared/formats'
import { api } from '../api.ts'
import { exportName } from './export-name.ts'

export type ExportFormat = 'stored' | 'guitar-pro'

/** Saves the song file as it is stored, or a Guitar Pro file made from it here in the browser. */
export async function downloadSong(song: Song, format: ExportFormat): Promise<void> {
  let { bytes } = await api.songFile(song.id)
  let extension = songExtension(song.path) ?? '.atex'
  if (format === 'guitar-pro') {
    // Brings the score engine, so the library loads it only when asked.
    const { toGuitarPro } = await import('./guitar-pro.ts')
    bytes = toGuitarPro(song.path, bytes)
    extension = '.gp'
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }))
  link.download = exportName(song, extension)
  link.click()
  // Some browsers read the address after the click has returned.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
