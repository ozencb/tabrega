import { createWorkerCall } from './worker-call.ts'

export interface Metadata {
  title: string
  artist: string
  album: string
  copyright: string
}

export const readMetadata = createWorkerCall<Uint8Array, Metadata>({
  worker: new URL('./metadata-worker.ts', import.meta.url),
  timeoutMs: 10_000,
})
