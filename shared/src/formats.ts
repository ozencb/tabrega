export const SONG_EXTENSIONS: readonly string[] = ['.atex', '.musicxml']
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_INDEX_BYTES = 5 * 1024 * 1024

export function songExtension(name: string): string | null {
  const lower = name.toLowerCase()
  return SONG_EXTENSIONS.find(ext => lower.endsWith(ext) && lower.length > ext.length) ?? null
}
