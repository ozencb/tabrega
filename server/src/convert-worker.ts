import { Logger, LogLevel } from '@coderline/alphatab'
import { parentPort } from 'node:worker_threads'
import { convert } from './convert.ts'

Logger.logLevel = LogLevel.None

parentPort?.on('message', ({ ext, bytes }: { ext: string; bytes: Uint8Array }) => parentPort?.postMessage(convert(ext, bytes)))
