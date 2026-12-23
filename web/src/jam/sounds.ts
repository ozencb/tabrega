export const SOUNDS_URL = '/jam-sounds/musescore-general-0.2.sf3'

/** Every SoundFont starts with this. */
const isSoundFont = (bytes: Uint8Array): boolean => String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF'

/**
 * alphaTab can load the file itself, but takes an error page for sounds and
 * then never gets ready. With `again`, a bad copy kept by the browser is replaced.
 */
export async function loadSounds(onProgress: (fraction: number) => void, signal: AbortSignal, again: boolean): Promise<Uint8Array> {
  const failed = new Error('The sounds could not be loaded.')
  try {
    const response = await fetch(SOUNDS_URL, { signal, cache: again ? 'reload' : 'default' })
    if (!response.ok || !response.body) throw failed
    const total = Number(response.headers.get('content-length')) || 0
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let loaded = 0
    const reader = response.body.getReader()
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      chunks.push(part.value)
      loaded += part.value.length
      if (total) onProgress(Math.min(loaded / total, 1))
    }
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
    if (!isSoundFont(bytes)) throw failed
    return bytes
  } catch {
    throw failed
  }
}
