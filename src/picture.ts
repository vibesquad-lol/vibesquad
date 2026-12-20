import { constants } from 'node:fs'
import { type FileHandle, open } from 'node:fs/promises'
import { cleanPicture, inspect, pickColors, pictureAnimation, pictureByteLimit, type PictureType } from '@vibesquad/core'
import { isWord, refusal, wordOf } from './words.ts'

const MAX_SIDE = 2000
/** What the site takes, and as much for all the frames of an animation together. */
const MOST_DOTS = 50_000_000

export type Prepared = {
  bytes: Uint8Array; type: PictureType; width: number; height: number; animated: boolean; stage: string; bar: string
}

const inMegabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024 * 10) / 10} MB`

/** Reads a picture and gives back only what can be seen in it, small enough for a post. The file itself stays as it is. */
export async function preparePicture(path: string): Promise<Prepared> {
  const original = await readFile(path)
  const animated = pictureAnimation(original)
  if (animated === null) throw refusal('wrong_kind')
  const { default: sharp } = await import('sharp')
  const options = { limitInputPixels: animated ? MOST_DOTS * 10 : MOST_DOTS, animated }
  try {
    let bytes = animated ? cleanAnimation(original) : null
    // No `keepMetadata`: sharp then leaves out the place, the camera and everything else that isn't the picture itself.
    bytes ??= await sharp(original, options).autoOrient().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 90, effort: animated ? 2 : 4 }).timeout({ seconds: 60 }).toBuffer()
    const picture = inspect(bytes)
    if (!picture || picture.hasPrivateData || picture.animated !== animated) throw refusal('wrong_kind')
    if (bytes.length > pictureByteLimit) throw tooBig(bytes.length)
    const { type, width, height } = picture
    const small = await sharp(bytes, { limitInputPixels: MOST_DOTS }).resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true })
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    return { bytes, type, width, height, animated, ...pickColors(small.data, small.info.width, small.info.height) }
  } catch (error) {
    if (isWord(wordOf(error))) throw error
    throw refusal(/pixel limit/.test((error as Error).message) ? 'too_many_dots' : 'wrong_kind')
  }
}

/** The frames as they are, when nothing has to change but what can't be seen. Null when sharp has to make it again. */
function cleanAnimation(original: Uint8Array): Uint8Array | null {
  const bytes = cleanPicture(original)
  const picture = inspect(bytes)
  if (picture && !picture.hasPrivateData && picture.animated && Math.max(picture.width, picture.height) <= MAX_SIDE) return bytes
  // sharp reads only the first frame of a moving PNG.
  if (original[0] === 0x89) throw refusal('wrong_kind', {}, 'VibeSquad can’t make that moving PNG smaller. Make it at most 2000 pixels on each side, or use a GIF.')
  return null
}

const tooBig = (bytes: number) =>
  refusal('too_big', {}, `That picture is ${inMegabytes(bytes)}, and it can be at most ${inMegabytes(pictureByteLimit)}. Make it smaller, then try again.`)

async function readFile(path: string): Promise<Uint8Array> {
  let file: FileHandle | undefined
  try {
    // Not waiting: a pipe has no end to wait for.
    file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
    const stat = await file.stat()
    if (!stat.isFile()) throw refusal('wrong_kind')
    if (stat.size > pictureByteLimit) throw tooBig(stat.size)
    // It can have grown since, or still be growing.
    const bytes = Buffer.alloc(pictureByteLimit + 1)
    let length = 0
    for (let last = -1; last !== 0 && length < bytes.length; length += last) {
      last = (await file.read(bytes, length, bytes.length - length, null)).bytesRead
    }
    if (length > pictureByteLimit) throw tooBig(length)
    return new Uint8Array(bytes.subarray(0, length))
  } catch (error) {
    throw isWord(wordOf(error)) ? error : refusal('no_file')
  } finally {
    await file?.close()
  }
}
