import { constants, copyFileSync, chmodSync, rmSync } from 'node:fs'
import { type FileHandle, open } from 'node:fs/promises'
import { type Inside, lookInside, videoBytesMost, videoSecondsMost, videoSecondsSlack, type videoTypes } from '@vibesquad/core'
import { isWord, refusal, wordOf } from './words.ts'

export type VideoType = (typeof videoTypes)[number]
export type Video = { type: VideoType; bytes: number; seconds: number }

/** Not waiting: a pipe has no end to wait for. */
async function reading<T>(path: string, work: (file: FileHandle, size: number) => Promise<T>, flags = constants.O_RDONLY): Promise<T> {
  let file: FileHandle | undefined
  try {
    file = await open(path, flags | constants.O_NONBLOCK)
    const stat = await file.stat()
    if (!stat.isFile()) throw refusal('wrong_kind')
    return await work(file, stat.size)
  } catch (error) {
    throw isWord(wordOf(error)) ? error : refusal('no_file')
  } finally {
    await file?.close()
  }
}

export async function readPart(file: FileHandle, start: number, end: number): Promise<Buffer> {
  const bytes = Buffer.alloc(Math.max(0, end - start))
  let length = 0
  for (let last = -1; last !== 0 && length < bytes.length; length += last) last = (await file.read(bytes, length, bytes.length - length, start + length)).bytesRead
  return bytes.subarray(0, length)
}

/** By what is in it, as a name can say anything. Null for what isn't one of ours: that can be a picture. */
function typeOf(first: Buffer): VideoType | null {
  if (first.length > 4 && first.readUInt32BE(0) === 0x1a45dfa3) return first.includes('webm') ? 'video/webm' : null
  const [kind, brand] = [first.toString('latin1', 4, 8), first.toString('latin1', 8, 12)]
  if (/^(moov|wide|mdat|pnot)$/.test(kind)) return 'video/quicktime'
  // Pictures and sound are made of the same boxes.
  if (kind !== 'ftyp' || /^(hei|hev|mif|msf|avi|M4A|M4B|M4P)/.test(brand)) return null
  return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4'
}

/** Also null when it can't be read: whoever reads it as a picture then says why. */
export const isVideo = (path: string): Promise<boolean> => reading(path, async (file) => typeOf(await readPart(file, 0, 64)) !== null).catch(() => false)

const minutes = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

async function check(file: FileHandle, size: number): Promise<Video & Pick<Inside, 'hide'>> {
  const type = typeOf(await readPart(file, 0, 64))
  if (!type) throw refusal('wrong_kind')
  if (size > videoBytesMost) throw refusal('too_big', {}, `That video is ${Math.round(size / 1024 ** 2)} MB. It can be at most 1 GB. Make it smaller, then try again.`)
  const { seconds, hide, all } = await lookInside(size, (start, end) => readPart(file, start, end))
  if (!all) throw refusal('video_unclear')
  if (seconds === null) throw refusal('video_unclear', {}, 'That video doesn’t say how long it is, so it wasn’t sent. Save it again as an MP4, then try again.')
  if (seconds > videoSecondsMost + videoSecondsSlack) throw refusal('video_too_long', {}, `That video is ${minutes(seconds)}. It can be at most 3 minutes. Make it shorter, then try again.`)
  return { type, bytes: size, seconds, hide }
}

/** Says why it can't go in a post, before anything is copied. */
export const checkVideo = (path: string): Promise<unknown> => reading(path, check)

/** Puts a copy at `to`, without the place where it was filmed. The file itself stays as it is, and can change or go away. */
export async function copyVideo(from: string, to: string): Promise<Video> {
  try {
    // On a Mac this takes no room and no time.
    copyFileSync(from, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
    chmodSync(to, 0o600)
    return await reading(to, async (file, size) => {
      const { hide, ...video } = await check(file, size)
      for (const { at, bytes } of hide) await file.write(bytes, 0, bytes.length, at)
      return video
    }, constants.O_RDWR)
  } catch (error) {
    rmSync(to, { force: true })
    throw error
  }
}
