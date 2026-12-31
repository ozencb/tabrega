export const SONG_EXTENSIONS: readonly string[] = ['.atex', '.musicxml']
/** Converted to alphaTex when a song is added. */
export const IMPORT_EXTENSIONS: readonly string[] = ['.gp3', '.gp4', '.gp5', '.gpx', '.gp', '.mxl', '.musicxml']
export const MAX_FILE_BYTES = 10 * 1024 * 1024
/** Titles, artists and albums. Longer ones only occur in broken or hostile files. */
export const MAX_FIELD_LENGTH = 500
export const MAX_INDEX_BYTES = 5 * 1024 * 1024

function extensionIn(extensions: readonly string[], name: string): string | null {
  const lower = name.toLowerCase()
  return extensions.find(ext => lower.endsWith(ext) && lower.length > ext.length) ?? null
}

export const songExtension = (name: string): string | null => extensionIn(SONG_EXTENSIONS, name)
export const importExtension = (name: string): string | null => extensionIn(IMPORT_EXTENSIONS, name)

/**
 * Both song formats are plain text. alphaTab picks a reader from the content, so
 * without this check a renamed archive would be unpacked with no size limit.
 */
export function isSongText(bytes: Uint8Array): boolean {
  const magic = String.fromCharCode(...bytes.subarray(0, 3))
  return !magic.startsWith('PK') && magic !== 'BCF' && !bytes.includes(0)
}

export const isXml = (bytes: Uint8Array): boolean => new TextDecoder().decode(bytes.subarray(0, 1000)).trimStart().startsWith('<')

export const looksLike = (ext: string, bytes: Uint8Array): boolean => isSongText(bytes) && isXml(bytes) === (ext === '.musicxml')
