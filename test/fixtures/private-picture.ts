import { readFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'

export const pictureFixture = (name: string) => readFileSync(new URL(name, import.meta.url))

function webpChunk(name: string, data: Buffer) {
  const chunk = Buffer.alloc(8 + data.length + data.length % 2)
  chunk.write(name)
  chunk.writeUInt32LE(data.length, 4)
  data.copy(chunk, 8)
  return chunk
}

export function privatePicture(name: 'animation.gif' | 'animation.png' | 'animation.webp') {
  const original = pictureFixture(name)
  if (name === 'animation.gif') {
    const comment = Buffer.from([0x21, 0xfe, 3, 65, 66, 67, 0])
    return Buffer.concat([original.subarray(0, -1), comment, original.subarray(-1)])
  }
  if (name === 'animation.png') {
    const text = Buffer.from('Location\0Example')
    const chunk = Buffer.alloc(text.length + 12)
    chunk.writeUInt32BE(text.length)
    chunk.write('tEXt', 4)
    text.copy(chunk, 8)
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
    return Buffer.concat([original.subarray(0, -12), chunk, original.subarray(-12)])
  }

  const frame = original.indexOf('ANMF')
  const end = frame + 8 + original.readUInt32LE(frame + 4)
  const nested = webpChunk('XMP ', Buffer.from('ABC'))
  const exif = webpChunk('EXIF', Buffer.from('ABC'))
  const result = Buffer.concat([
    original.subarray(0, frame), exif, original.subarray(frame, end), nested,
    original.subarray(end), webpChunk('XMP ', Buffer.from('ABC')),
  ])
  result.writeUInt32LE(result.length - 8, 4)
  result.writeUInt32LE(end - frame - 8 + nested.length, frame + exif.length + 4)
  result[20] |= 12
  return result
}

export function largePng(width: number, height: number) {
  const bytes = pictureFixture('picture.png')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  bytes.writeUInt32BE(crc32(bytes.subarray(12, 29)), 29)
  return bytes
}
