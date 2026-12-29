import { serve } from '@hono/node-server'
import { accessSync, constants, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.ts'
import type { Config } from './context.ts'
import { openDb } from './db.ts'
import { scanLibrary } from './library.ts'

function stop(message: string): never {
  console.error(message)
  process.exit(1)
}

const webDir = fileURLToPath(new URL('../../web/dist', import.meta.url))

const config: Config = {
  dataDir: resolve(process.env.DATA_DIR ?? 'data'),
  // There is no login, so other devices can connect only when the user allows it.
  host: process.env.HOST || '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
  allowPrivateSources: process.env.ALLOW_PRIVATE_SOURCES === 'true',
  publicOrigin: process.env.PUBLIC_ORIGIN?.replace(/\/$/, '') || null,
  webDir: existsSync(webDir) ? webDir : null,
  demo: process.env.DEMO_MODE === 'true',
}

try {
  mkdirSync(join(config.dataDir, 'library'), { recursive: true })
  for (const dir of [config.dataDir, join(config.dataDir, 'library')]) accessSync(dir, constants.W_OK)
} catch {
  stop(`The data folder ${config.dataDir} is not writable. Create it and give the user running Tabrega write access, or set DATA_DIR to another folder.`)
}

if (config.publicOrigin && (!URL.canParse(config.publicOrigin) || new URL(config.publicOrigin).origin !== config.publicOrigin)) {
  stop(`PUBLIC_ORIGIN must be a full address without a path, such as https://${config.publicOrigin.replace(/^\w+:\/\//, '').split('/')[0]}.`)
}

function openDatabase(file: string) {
  try {
    return openDb(file)
  } catch (error) {
    return stop(
      `The database ${file} could not be opened: ${(error as Error).message}. Check that it is writable, or move it away to start a new one. Your songs are not affected, but favorites, setlists and links are kept in it.`,
    )
  }
}

const db = openDatabase(join(config.dataDir, 'app.db'))
const ctx = { db, config }
const app = createApp(ctx)
const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, info => {
  console.log(`Tabrega is running at http://localhost:${info.port}`)
  scanLibrary(ctx).then(
    ({ unreadable }) => unreadable.length && console.warn(`These could not be opened in the library folder:\n  ${unreadable.join('\n  ')}`),
    error => console.error('Could not scan the library.', error),
  )
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => process.exit(0))
    if ('closeAllConnections' in server) server.closeAllConnections()
  })
}
