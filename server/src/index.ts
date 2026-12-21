import { serve } from '@hono/node-server'
import { accessSync, constants, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.ts'
import type { Config } from './context.ts'
import { openDb } from './db.ts'
import { scanLibrary } from './library.ts'

const webDir = fileURLToPath(new URL('../../web/dist', import.meta.url))

const config: Config = {
  dataDir: resolve(process.env.DATA_DIR ?? 'data'),
  port: Number(process.env.PORT ?? 3000),
  allowPrivateSources: process.env.ALLOW_PRIVATE_SOURCES === 'true',
  publicOrigin: process.env.PUBLIC_ORIGIN?.replace(/\/$/, '') || null,
  webDir: existsSync(webDir) ? webDir : null,
}

try {
  mkdirSync(join(config.dataDir, 'library'), { recursive: true })
  for (const dir of [config.dataDir, join(config.dataDir, 'library')]) accessSync(dir, constants.W_OK)
} catch {
  console.error(
    `The data folder ${config.dataDir} is not writable. Create it and give the user running Tabrega write access, or set DATA_DIR to another folder.`,
  )
  process.exit(1)
}

const db = openDb(join(config.dataDir, 'app.db'))
const ctx = { db, config }
const app = createApp(ctx)
const server = serve({ fetch: app.fetch, port: config.port }, info => {
  console.log(`Tabrega is running at http://localhost:${info.port}`)
  scanLibrary(ctx).catch(error => console.error('Could not scan the library.', error))
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => process.exit(0))
    if ('closeAllConnections' in server) server.closeAllConnections()
  })
}
