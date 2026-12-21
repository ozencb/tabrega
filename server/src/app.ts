import { serveStatic } from '@hono/node-server/serve-static'
import type { ApiError } from '@tabrega/shared/api'
import { Hono } from 'hono'
import { compress } from 'hono/compress'
import { HttpError, type Context } from './context.ts'

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ')

const apiError = (code: string, message: string): ApiError => ({ error: { code, message } })

function isAllowedOrigin(origin: string | undefined, host: string | undefined, publicOrigin: string | null): boolean {
  if (!origin || !URL.canParse(origin)) return false
  return publicOrigin ? origin === publicOrigin : new URL(origin).host === host
}

export function createApp(ctx: Context): Hono {
  const { config } = ctx
  const app = new Hono()

  app.use(compress())
  app.use(async (c, next) => {
    await next()
    c.res.headers.set('X-Content-Type-Options', 'nosniff')
    c.res.headers.set('Referrer-Policy', 'no-referrer')
    c.res.headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY)
  })
  // There is no login, so this is what stops other websites from changing the library.
  app.use(async (c, next) => {
    const reads = c.req.method === 'GET' || c.req.method === 'HEAD'
    if (!reads && !isAllowedOrigin(c.req.header('origin'), c.req.header('host'), config.publicOrigin)) {
      return c.json(apiError('bad-origin', 'This request did not come from the Tabrega page. If you use a proxy, set PUBLIC_ORIGIN.'), 403)
    }
    await next()
  })

  if (config.webDir) {
    const root = config.webDir
    const isPage = (path: string) => !path.startsWith('/api/') && !/\.\w+$/.test(path)
    app.use(async (c, next) => {
      await next()
      if (c.res.status !== 200 || c.req.path.startsWith('/api/')) return
      const hashed = c.req.path.startsWith('/assets/')
      c.res.headers.set('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache')
    })
    app.get('*', async (c, next) => {
      if (c.req.path.startsWith('/api/')) return next()
      return serveStatic({ root, ...(isPage(c.req.path) ? { path: 'index.html' } : {}) })(c, next)
    })
  }

  app.notFound(c => c.json(apiError('not-found', 'There is nothing at this address.'), 404))
  app.onError((error, c) => {
    if (error instanceof HttpError) return c.json(apiError(error.code, error.message), error.status)
    console.error(error)
    return c.json(apiError('internal', 'Something went wrong on the server. Its log has the details.'), 500)
  })
  return app
}
