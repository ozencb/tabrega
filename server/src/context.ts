import type { Database } from 'better-sqlite3'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

export interface Config {
  dataDir: string
  host: string
  port: number
  allowPrivateSources: boolean
  publicOrigin: string | null
  webDir: string | null
  /** Refuses every change, for a public site that anyone may try. */
  demo: boolean
}

export interface Context {
  db: Database
  config: Config
}

/** An error whose message is meant for the user. */
export class HttpError extends Error {
  readonly status: ContentfulStatusCode
  readonly code: string

  constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}
