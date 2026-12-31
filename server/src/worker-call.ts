import { Worker } from 'node:worker_threads'

/**
 * Song files can come from strangers, so they are parsed in a worker that is
 * replaced when a file hangs it or uses too much memory.
 */
export function createWorkerCall<In, Out>(options: { worker: URL; timeoutMs: number }): (input: In) => Promise<Out | null> {
  let worker: Worker | null = null
  let queue: Promise<unknown> = Promise.resolve()

  function run(input: In): Promise<Out | null> {
    const current = (worker ??= new Worker(options.worker, { resourceLimits: { maxOldGenerationSizeMb: 512 } }))
    current.ref()
    return new Promise(resolve => {
      const finish = (result: Out | null, broken: boolean) => {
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
      const onMessage = (result: Out | null) => finish(result, false)
      const onBroken = () => finish(null, true)
      const timer = setTimeout(onBroken, options.timeoutMs)
      current.on('message', onMessage)
      current.on('error', onBroken)
      current.on('exit', onBroken)
      current.postMessage(input)
    })
  }

  return input => {
    const result = queue.then(() => run(input))
    queue = result
    return result
  }
}
