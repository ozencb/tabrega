const BOM = '\uFEFF'

export interface SongText {
  /** With plain line breaks, as the editor uses them. */
  text: string
  /** Turns edited text back into the file's own line breaks and byte order mark. */
  toFile(text: string): string
}

/** Returns null for files that are not UTF-8, which would be damaged by saving. */
export function readSongText(bytes: Uint8Array): SongText | null {
  let content: string
  try {
    content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return null
  }
  const mark = content.startsWith(BOM) ? BOM : ''
  const lineBreak = content.includes('\r\n') ? '\r\n' : '\n'
  return {
    text: content.slice(mark.length).replaceAll('\r\n', '\n'),
    toFile: text => mark + text.replaceAll('\n', lineBreak),
  }
}
