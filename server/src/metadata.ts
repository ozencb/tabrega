import { Worker } from 'node:worker_threads'

export interface Metadata {
  title: string
  artist: string
  album: string
  copyright: string
}

export type MetadataReader = (bytes: Uint8Array) => Promise<Metadata | null>

/**
 * Song files can come from strangers, so they are parsed in a worker that is
 * replaced when a file hangs it or uses too much memory.
 */
export function createMetadataReader(options: { worker: URL; timeoutMs: number }): MetadataReader {
  let worker: Worker | null = null
  let queue: Promise<unknown> = Promise.resolve()

  function parse(bytes: Uint8Array): Promise<Metadata | null> {
    const current = (worker ??= new Worker(options.worker, { resourceLimits: { maxOldGenerationSizeMb: 512 } }))
    current.ref()
    return new Promise(resolve => {
      const finish = (result: Metadata | null, broken: boolean) => {
        clearTimeout(timer)
        current.off('message', onMessage)
        current.off('error', onBroken)
        current.off('exit', onBroken)
        if (broken) {
          worker = null
          current.on('error', () => {})
          void current.terminate()
        } else {
          current.unref()
        }
        resolve(result)
      }
      const onMessage = (result: Metadata | null) => finish(result, false)
      const onBroken = () => finish(null, true)
      const timer = setTimeout(onBroken, options.timeoutMs)
      current.on('message', onMessage)
      current.on('error', onBroken)
      current.on('exit', onBroken)
      current.postMessage(bytes)
    })
  }

  return bytes => {
    const result = queue.then(() => parse(bytes))
    queue = result
    return result
  }
}

export const readMetadata = createMetadataReader({
  worker: new URL('./metadata-worker.ts', import.meta.url),
  timeoutMs: 10_000,
})
