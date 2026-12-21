export const SONG_EXTENSIONS: readonly string[] = ['.atex', '.musicxml']
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_INDEX_BYTES = 5 * 1024 * 1024

export function songExtension(name: string): string | null {
  const lower = name.toLowerCase()
  return SONG_EXTENSIONS.find(ext => lower.endsWith(ext) && lower.length > ext.length) ?? null
}

/**
 * Both song formats are plain text. alphaTab picks a reader from the content, so
 * without this check a renamed archive would be unpacked with no size limit.
 */
export function isSongText(bytes: Uint8Array): boolean {
  const magic = String.fromCharCode(...bytes.subarray(0, 3))
  return !magic.startsWith('PK') && magic !== 'BCF' && !bytes.includes(0)
}
