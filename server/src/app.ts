import { serveStatic } from '@hono/node-server/serve-static'
import type { ApiError } from '@tabrega/shared/api'
import { Hono } from 'hono'
import { compress } from 'hono/compress'
import { readFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { HttpError, type Context } from './context.ts'
import { demoPage, robots, sitemap } from './demo-seo.ts'
import { apiRoutes } from './routes.ts'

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

function cacheControl(path: string): string {
  if (path.startsWith('/assets/') || /^\/jam-sounds\/.*\.sf3$/.test(path)) return 'public, max-age=31536000, immutable'
  // These come from a pinned alphaTab version, and the sound file alone is over 1 MB.
  if (/^\/(font|soundfont)\//.test(path)) return 'public, max-age=604800'
  return 'no-cache'
}

const LOCAL_NAME = /(^[^.]+|\.(localhost|local|lan|internal|home\.arpa))$/

/**
 * A hostile site can point its own domain at this server and then pass any
 * origin check. It cannot do that with IP addresses or local-only names.
 */
function isAllowedHost(host: string | undefined, publicOrigin: string | null): boolean {
  if (!host || !URL.canParse(`http://${host}`)) return false
  if (publicOrigin && host === new URL(publicOrigin).host) return true
  const name = new URL(`http://${host}`).hostname
  return isIP(name.replace(/^\[|\]$/g, '')) !== 0 || LOCAL_NAME.test(name)
}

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
  app.use(async (c, next) => {
    if (!isAllowedHost(c.req.header('host'), config.publicOrigin)) {
      return c.json(apiError('bad-host', 'Tabrega does not know this address. Set PUBLIC_ORIGIN to the address you use, such as https://tabs.example.com.'), 403)
    }
    await next()
  })
  // There is no login, so this is what stops other websites from changing the library.
  app.use(async (c, next) => {
    const reads = c.req.method === 'GET' || c.req.method === 'HEAD'
    if (!reads && !isAllowedOrigin(c.req.header('origin'), c.req.header('host'), config.publicOrigin)) {
      return c.json(apiError('bad-origin', 'This request did not come from the Tabrega page. If you use a proxy, set PUBLIC_ORIGIN.'), 403)
    }
    if (!reads && config.demo) return c.json(apiError('demo', 'This is a demo, so changes are not saved on the server.'), 403)
    await next()
  })

  app.route('/api', apiRoutes(ctx))

  if (config.webDir) {
    const root = config.webDir
    const isPage = (path: string) => !path.startsWith('/api/') && !/\.\w+$/.test(path)
    app.use(async (c, next) => {
      await next()
      if (c.res.status !== 200 || c.req.path.startsWith('/api/')) return
      c.res.headers.set('Cache-Control', cacheControl(c.req.path))
    })
    // Tells the web app before it draws anything.
    const shell = config.demo ? readFileSync(join(root, 'index.html'), 'utf8') : null
    if (config.demo) {
      const origin = config.publicOrigin
      app.get('/robots.txt', c => c.text(robots(origin)))
      if (origin) app.get('/sitemap.xml', c => c.body(sitemap(origin), 200, { 'Content-Type': 'application/xml' }))
    }
    app.get('*', async (c, next) => {
      if (c.req.path.startsWith('/api/')) return next()
      if (shell && (isPage(c.req.path) || c.req.path === '/index.html')) return c.html(demoPage(shell, c.req.path, config.publicOrigin))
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
