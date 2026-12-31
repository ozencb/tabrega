import { looksLike } from '@tabrega/shared/formats'
import { inflateRawSync } from 'node:zlib'

export const MAX_UNPACKED_BYTES = 64 * 1024 * 1024
export const MAX_ENTRIES = 1000

const ZIP_ENTRY = 0x04034b50
const ZIP_DESCRIPTOR = 0x08074b50
const SECTOR = 4096

interface Limits {
  bytes: number
  entries: number
}

export class TooLargeError extends Error {}

const startsWith = (bytes: Buffer, magic: string, at = 0) => bytes.toString('latin1', at, at + magic.length) === magic

function inflate(bytes: Buffer, maxBytes: number): { size: number; packedSize: number } {
  try {
    const result = inflateRawSync(bytes, { info: true, maxOutputLength: Math.max(1, maxBytes) }) as unknown as {
      buffer: Buffer
      engine: { bytesWritten: number }
    }
    return { size: result.buffer.length, packedSize: result.engine.bytesWritten }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new TooLargeError()
    throw error
  }
}

/**
 * alphaTab limits each entry but not all of them together. This reads entries in
 * order, as alphaTab does, because the archive's own directory can say otherwise.
 */
function checkZip(bytes: Buffer, required: string, limits: Limits): boolean {
  let at = 0
  let total = 0
  let found = false
  for (let entries = 1; at + 4 <= bytes.length && bytes.readUInt32LE(at) === ZIP_ENTRY; entries++) {
    if (entries > limits.entries) throw new TooLargeError()
    const flags = bytes.readUInt16LE(at + 6)
    const method = bytes.readUInt16LE(at + 8)
    // alphaTab reads both lengths as signed and would jump backwards.
    const nameLength = bytes.readInt16LE(at + 26)
    const extraLength = bytes.readInt16LE(at + 28)
    if (nameLength < 0 || extraLength < 0) return false
    const nameEnd = at + 30 + nameLength
    const start = nameEnd + extraLength
    let size = bytes.readUInt32LE(at + 22)
    let packedSize = size
    if (method === 8) ({ size, packedSize } = inflate(bytes.subarray(start), limits.bytes - total))
    else if (method !== 0) return false
    total += size
    if (total > limits.bytes) throw new TooLargeError()
    found ||= bytes.toString('utf8', at + 30, nameEnd) === required
    at = start + packedSize
    if (at > bytes.length) return false
    if (flags & 8) at += bytes.readUInt32LE(at) === ZIP_DESCRIPTOR ? 16 : 12
  }
  return found
}

/** Unpacks the outer layer of a Guitar Pro 6 file. */
function unpackGpx(bytes: Buffer, maxBytes: number): Buffer | null {
  const length = bytes.readInt32LE(4)
  if (length > maxBytes) throw new TooLargeError()
  if (length < 4) return null
  const out = Buffer.alloc(length)
  let size = 0
  let position = 64
  const end = bytes.length * 8

  const bit = () => {
    const value = (bytes[position >> 3]! >> (7 - (position % 8))) & 1
    position++
    return value
  }
  const highFirst = (count: number) => {
    let value = 0
    for (let i = 0; i < count; i++) value = (value << 1) | bit()
    return value
  }
  const lowFirst = (count: number) => {
    let value = 0
    for (let i = 0; i < count; i++) value |= bit() << i
    return value
  }

  while (size < length && position < end) {
    if (bit()) {
      const width = highFirst(4)
      const offset = lowFirst(width)
      const count = Math.min(offset, lowFirst(width))
      if (offset > size) return null
      for (let i = 0; i < count && size < length; i++, size++) out[size] = out[size - offset]!
    } else {
      for (let count = lowFirst(2); count > 0 && size < length; count--) out[size++] = highFirst(8)
    }
  }
  return out.subarray(0, size)
}

/** Entries can share sectors, so a small file can claim to hold a lot. Reads them as alphaTab does. */
function checkSectors(bytes: Buffer, limits: Limits): boolean {
  const data = bytes.subarray(4)
  let entries = 0
  let total = 0
  let pointers = 0
  for (let at = SECTOR; at + 3 < data.length; at += SECTOR) {
    if (data.readInt32LE(at) !== 2) continue
    if (++entries > limits.entries) throw new TooLargeError()
    const size = data.readInt32LE(at + 140)
    if (size < 0) return false
    total += size
    if (total > limits.bytes) throw new TooLargeError()
    for (let pointer = at + 148; ; pointer += 4) {
      const sector = data.readInt32LE(pointer)
      if (sector === 0) break
      if (sector < 0 || sector * SECTOR >= data.length) return false
      if (++pointers > limits.bytes / SECTOR) throw new TooLargeError()
      at = Math.max(at, sector * SECTOR)
    }
  }
  return true
}

function check(ext: string, bytes: Buffer, limits: Limits): Uint8Array | null {
  switch (ext) {
    case '.musicxml':
      return looksLike(ext, bytes) ? bytes : null
    case '.gp':
      return checkZip(bytes, 'Content/score.gpif', limits) ? bytes : null
    case '.mxl':
      return checkZip(bytes, 'META-INF/container.xml', limits) ? bytes : null
    case '.gpx': {
      const plain = startsWith(bytes, 'BCFZ') ? unpackGpx(bytes, limits.bytes) : bytes
      if (!plain || !startsWith(plain, 'BCFS')) return null
      return checkSectors(plain, limits) ? plain : null
    }
    default:
      return startsWith(bytes, 'FICHIER GUITAR PRO', 1) ? bytes : null
  }
}

/** Returns bytes that are safe to give to alphaTab, or null when they are not what the extension says. */
export function checkImport(ext: string, bytes: Uint8Array, limits: Limits = { bytes: MAX_UNPACKED_BYTES, entries: MAX_ENTRIES }): Uint8Array | null {
  try {
    return check(ext, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), limits)
  } catch (error) {
    if (error instanceof TooLargeError) throw error
    return null
  }
}
