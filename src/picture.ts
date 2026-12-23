import { constants } from 'node:fs'
import { type FileHandle, open } from 'node:fs/promises'
import { cleanPicture, inspect, pickColors, pictureAnimation, pictureByteLimit, type PictureType } from '@vibesquad/core'
import { isWord, refusal, wordOf } from './words.ts'

const MAX_SIDE = 2000
/** A still one is made smaller here, so it can be much bigger than what is sent. 268 million pixels is what sharp takes by itself. */
const STILL = { bytes: 100 * 1024 * 1024, dots: 16_383 ** 2 }
/** A moving one mostly goes as it is. The pixels are those of all its frames together. */
const MOVING = { bytes: pictureByteLimit, dots: 500_000_000 }

export type Prepared = {
  bytes: Uint8Array; type: PictureType; width: number; height: number; animated: boolean; stage: string; bar: string
}

const inMegabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024 * 10) / 10} MB`

let last: Promise<unknown> = Promise.resolve()
/**
 * Reads a picture and gives back only what can be seen in it, small enough for a post. The file itself stays as it is. One at
 * a time, because a very big one can take gigabytes of memory.
 */
export function preparePicture(path: string): Promise<Prepared> {
  const mine = last.then(() => prepare(path))
  last = mine.catch(() => {})
  return mine
}

async function prepare(path: string): Promise<Prepared> {
  const { original, animated } = await readPicture(path)
  const { default: sharp } = await import('sharp')
  const options = { limitInputPixels: (animated ? MOVING : STILL).dots, animated }
  try {
    let bytes = animated ? cleanAnimation(original) : null
    // No `keepMetadata`: sharp then leaves out the place, the camera and everything else that isn't the picture itself.
    bytes ??= await sharp(original, options).autoOrient().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 90, effort: animated ? 2 : 4 }).timeout({ seconds: 60 }).toBuffer()
    const picture = inspect(bytes)
    if (!picture || picture.hasPrivateData || picture.animated !== animated) throw refusal('wrong_kind')
    if (bytes.length > pictureByteLimit) {
      throw tooBig(`Made ready for a post, that picture is ${inMegabytes(bytes.length)}, and it can be at most ${inMegabytes(pictureByteLimit)}. Make it smaller`)
    }
    const { type, width, height } = picture
    const small = await sharp(bytes).resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true })
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    return { bytes, type, width, height, animated, ...pickColors(small.data, small.info.width, small.info.height) }
  } catch (error) {
    if (isWord(wordOf(error))) throw error
    const { message } = error as Error
    if (message.startsWith('timeout:')) throw tooBig('It took too long to make that picture ready for a post. Make it smaller')
    throw /pixel limit/.test(message) ? tooManyDots(animated) : refusal('wrong_kind')
  }
}

/** The frames as they are, when nothing has to change but what can't be seen. Null when sharp has to make it again. */
function cleanAnimation(original: Uint8Array): Uint8Array | null {
  const bytes = cleanPicture(original)
  const picture = inspect(bytes)
  if (picture && !picture.hasPrivateData && picture.animated && Math.max(picture.width, picture.height) <= MAX_SIDE) return bytes
  // sharp reads only the first frame of a moving PNG.
  if (original[0] === 0x89) throw refusal('wrong_kind', {}, 'vibesquad can’t make that moving PNG smaller. Make it at most 2000 pixels on each side, or use a GIF.')
  return null
}

const tooBig = (what: string) => refusal('too_big', {}, `${what}, then try again.`)
const movingTooBig = (bytes: number) =>
  tooBig(`That moving picture is ${inMegabytes(bytes)}, and a moving one can be at most ${inMegabytes(MOVING.bytes)}. Make it smaller or shorter`)

const tooManyDots = (animated: boolean) => refusal('too_many_dots', {}, animated
  ? 'That moving picture has too many pixels. All its frames together can have at most 500 million. Make it smaller or shorter, then try again.'
  : 'That picture has too many pixels. It can have at most 268 million, such as 16,383 by 16,383. Make it smaller, then try again.')

/** Reads no more of the file than a picture of its kind can have, and makes no more room than the file needs. */
async function readPicture(path: string): Promise<{ original: Uint8Array; animated: boolean }> {
  let file: FileHandle | undefined
  try {
    // Not waiting: a pipe has no end to wait for.
    file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
    const stat = await file.stat()
    if (!stat.isFile()) throw refusal('wrong_kind')
    if (stat.size > STILL.bytes) throw fileTooBig(stat.size)
    // More than what a moving one can have is only read once it doesn't look like one.
    let most = MOVING.bytes
    let bytes = Buffer.alloc(0)
    let length = 0
    // It can have grown since, or still be growing, so there is always room for one more. Full means that there is more to read.
    while (length === bytes.length) {
      if (length > most) {
        if (most === STILL.bytes) throw fileTooBig(length)
        if (isMoving(bytes)) throw movingTooBig(Math.max(length, stat.size))
        most = STILL.bytes
      }
      const roomier = Buffer.alloc(Math.min(Math.max(stat.size, length * 2), most) + 1)
      bytes.copy(roomier)
      bytes = roomier
      for (let last = -1; last !== 0 && length < bytes.length; length += last) {
        last = (await file.read(bytes, length, bytes.length - length, null)).bytesRead
      }
    }
    const original = bytes.subarray(0, length)
    const animated = isMoving(original)
    // Something long can come before what says that it moves.
    if (animated && length > MOVING.bytes) throw movingTooBig(length)
    return { original, animated }
  } catch (error) {
    throw isWord(wordOf(error)) ? error : refusal('no_file')
  } finally {
    await file?.close()
  }
}

const fileTooBig = (bytes: number) => tooBig(
  `That file is ${inMegabytes(bytes)}. A picture can be at most ${inMegabytes(STILL.bytes)}, and a moving one at most ${inMegabytes(MOVING.bytes)}. Make it smaller`,
)

function isMoving(bytes: Uint8Array): boolean {
  const animated = pictureAnimation(bytes)
  if (animated === null) throw refusal('wrong_kind')
  return animated
}
