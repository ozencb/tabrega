import { exporter, importer, Settings } from '@coderline/alphatab'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { readMetadata, type Metadata } from '../src/metadata.ts'
import { createWorkerCall } from '../src/worker-call.ts'
import { fixture, text } from './helpers.ts'

test.each(['ode-to-joy.atex', 'ode-to-joy.musicxml'])('reads %s', async name => {
  expect(await readMetadata(fixture(name))).toMatchObject({
    title: 'Ode to Joy',
    artist: 'Ludwig van Beethoven',
    copyright: 'Public domain',
  })
})

test('returns null for files it cannot read', async () => {
  expect(await readMetadata(new Uint8Array([1, 2, 3]))).toBeNull()
  expect(await readMetadata(text('\\title "X"\n0.9.4 |'))).toBeNull()
  expect(await readMetadata(text('hello world'))).toBeNull()
})

test('a stuck file times out and does not block the next one', async () => {
  const worker = join(mkdtempSync(join(tmpdir(), 'tabrega-worker-')), 'worker.mjs')
  writeFileSync(
    worker,
    `import { parentPort } from 'node:worker_threads'
     parentPort.on('message', bytes => { if (bytes[0] === 0) while (true); parentPort.postMessage({ title: 'ok', artist: '', album: '', copyright: '' }) })`,
  )
  const read = createWorkerCall<Uint8Array, Metadata>({ worker: pathToFileURL(worker), timeoutMs: 300 })
  const [stuck, next] = await Promise.all([read(new Uint8Array([0])), read(new Uint8Array([1]))])
  expect(stuck).toBeNull()
  expect(next).toMatchObject({ title: 'ok' })
})

test('never unpacks archives, whatever they are called', async () => {
  const settings = new Settings()
  const score = importer.ScoreLoader.loadScoreFromBytes(fixture('ode-to-joy.atex'), settings)
  const zip = new exporter.Gp7Exporter().export(score, settings)
  expect(importer.ScoreLoader.loadScoreFromBytes(zip, settings).title).toBe('Ode to Joy')
  expect(await readMetadata(zip)).toBeNull()
})

test('reads very short songs', async () => {
  expect(await readMetadata(text('\\title "A"\n0.1.4 |'))).toMatchObject({ title: 'A' })
  expect(await readMetadata(text('\uFEFF\\title "B"'))).toMatchObject({ title: 'B' })
})
