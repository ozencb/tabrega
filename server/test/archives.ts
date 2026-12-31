import { exporter, importer, Settings } from '@coderline/alphatab'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { text } from './helpers.ts'

const SECTOR = 4096

export function zip(entries: [name: string, data: Uint8Array][]): Uint8Array {
  const parts = entries.flatMap(([name, data]) => {
    const packed = deflateRawSync(data)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(8, 8)
    header.writeUInt32LE(packed.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(Buffer.byteLength(name), 26)
    return [header, Buffer.from(name), packed]
  })
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  return new Uint8Array(Buffer.concat([...parts, end]))
}

export function gp(tex: string): Uint8Array {
  const settings = new Settings()
  const reader = new importer.AlphaTexImporter()
  reader.initFromString(tex, settings)
  return new exporter.Gp7Exporter().export(reader.readScore(), settings)
}

function scoreInside(file: Uint8Array): Buffer {
  const bytes = Buffer.from(file)
  const name = 'Content/score.gpif'
  const at = bytes.indexOf(name)
  const nameEnd = at + name.length
  return inflateRawSync(bytes.subarray(nameEnd + bytes.readUInt16LE(at - 2)))
}

/** Guitar Pro 6's packing, without ever pointing back at earlier bytes. */
function pack(data: Uint8Array): Uint8Array {
  const bits: number[] = []
  for (let i = 0; i < data.length; i += 3) {
    const run = data.subarray(i, i + 3)
    bits.push(0, run.length & 1, run.length >> 1)
    for (const byte of run) for (let bit = 7; bit >= 0; bit--) bits.push((byte >> bit) & 1)
  }
  const packed = new Uint8Array(Math.ceil(bits.length / 8))
  bits.forEach((bit, i) => (packed[i >> 3]! |= bit << (7 - (i % 8))))
  return packed
}

export function gpx(tex: string, packed = false): Uint8Array {
  const score = scoreInside(gp(tex))
  const count = Math.ceil(score.length / SECTOR)
  const sectors = Buffer.alloc(SECTOR * (2 + count))
  sectors.writeInt32LE(2, SECTOR)
  sectors.write('score.gpif', SECTOR + 4)
  sectors.writeInt32LE(score.length, SECTOR + 140)
  for (let i = 0; i < count; i++) sectors.writeInt32LE(2 + i, SECTOR + 148 + 4 * i)
  score.copy(sectors, 2 * SECTOR)
  const plain = Buffer.concat([Buffer.from('BCFS'), sectors])
  if (!packed) return new Uint8Array(plain)
  const length = Buffer.alloc(4)
  length.writeInt32LE(plain.length)
  return new Uint8Array(Buffer.concat([Buffer.from('BCFZ'), length, pack(plain)]))
}

export function mxl(xml: Uint8Array): Uint8Array {
  const container = '<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>'
  return zip([['META-INF/container.xml', text(container)], ['score.xml', xml]])
}
