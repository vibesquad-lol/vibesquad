import { writeFileSync, mkdirSync, symlinkSync, truncateSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import sharp, { type Sharp } from 'sharp'
import { afterAll, expect, test, vi } from 'vitest'
import { contrastWithWhite, inspect } from '@vibesquad/core'
import { preparePicture } from '../src/picture.ts'
import { pictureFixture, privatePicture } from './fixtures/private-picture.ts'
import { removeTemporaryFolders, temporaryFolder } from './home.ts'

afterAll(removeTemporaryFolders)

/** Makes a file look smaller than it is, as one does that is still being written, counts what is read of it, and the most room that was made for it. */
const growing = { looks: 0, read: 0, room: 0 }
const events: string[] = []
vi.mock(import('node:fs/promises'), async (original) => {
  const real = await original()
  const open: typeof real.open = async (...args) => {
    events.push('start')
    const file = await real.open(...args)
    if (!growing.looks) return file
    return new Proxy(file, {
      get(_target, name) {
        if (name === 'stat') return async () => Object.assign(await file.stat(), { size: growing.looks })
        if (name === 'readFile') return async () => { const all = await file.readFile(); growing.read += all.length; return all }
        if (name === 'read') return async (...how: [Buffer, number, number, number | null]) => {
          const part = await file.read(...how)
          growing.read += part.bytesRead
          growing.room = Math.max(growing.room, how[0].length)
          return part
        }
        const value = file[name as keyof typeof file]
        return typeof value === 'function' ? (value as () => unknown).bind(file) : value
      },
    })
  }
  return { ...real, open }
})

const folder = temporaryFolder()
let count = 0
function file(bytes: Uint8Array, name = `file-${++count}`): string {
  const path = join(folder, name)
  writeFileSync(path, bytes)
  return path
}
const MB = 1024 * 1024
/** The picture with nothing after it, up to this size. It takes no room on the disk. */
function fileOf(size: number, bytes: Uint8Array): string {
  const path = file(bytes)
  truncateSync(path, size)
  return path
}
const flat = (side: number) =>
  sharp({ create: { width: side, height: side, channels: 3, background: '#f80' }, limitInputPixels: false }).png({ compressionLevel: 1 }).toBuffer()
const noise = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 60 } } })

test('a photo loses its location and is at most 2000px; an animation stays animated', async () => {
  // Taken with the phone on its side, with a place in it.
  const photo = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: '#0a7c7a' } })
    .withExif({ IFD0: { Make: 'Example phone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '40/1 26/1 46/1' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer()
  expect(inspect(photo)).toMatchObject({ hasPrivateData: true, width: 3000 })
  expect(photo.toString('latin1')).toContain('Example phone')
  expect((await sharp(photo).metadata()).orientation).toBe(6)
  const prepared = await preparePicture(file(photo, 'photo.txt'))
  expect(prepared).toMatchObject({ width: 667, height: 2000, animated: false, type: 'image/webp' })
  expect(inspect(prepared.bytes)).toMatchObject({ type: 'image/webp', hasPrivateData: false, width: 667, height: 2000 })
  expect(Buffer.from(prepared.bytes).toString('latin1')).not.toMatch(/Example|Exif/)
  expect(contrastWithWhite(prepared.bar)).toBeGreaterThanOrEqual(4.5)

  for (const name of ['animation.gif', 'animation.png', 'animation.webp'] as const) {
    const animation = await preparePicture(file(privatePicture(name)))
    expect(animation, name).toMatchObject({ animated: true, width: 16, height: 8 })
    expect(inspect(animation.bytes), name).toMatchObject({ animated: true, hasPrivateData: false })
  }
})

test('a big still picture also comes in its full size, up to 5120px, without its location; a smaller or a moving one doesn’t', async () => {
  const photo = await sharp({ create: { width: 6000, height: 3000, channels: 3, background: '#0a7c7a' } })
    .withExif({ IFD0: { Make: 'Example phone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '40/1 26/1 46/1' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer()
  const { width, height, full } = await preparePicture(file(photo))
  expect([width, height]).toEqual([1000, 2000])
  expect(inspect(full!)).toMatchObject({ type: 'image/webp', width: 2560, height: 5120, hasPrivateData: false })
  expect(Buffer.from(full!).toString('latin1')).not.toMatch(/Example|Exif/)
  expect(inspect((await preparePicture(file(await flat(2400)))).full!)).toMatchObject({ width: 2400, height: 2400 })
  for (const path of [file(await flat(2000)), file(privatePicture('animation.gif'))]) expect(await preparePicture(path)).not.toHaveProperty('full')
})

test('a full size that would be more than 10 MB is made smaller until it fits', async () => {
  const { full } = await preparePicture(file(await noise(5000, 5000).png({ compressionLevel: 0 }).toBuffer()))
  expect(full!.length).toBeLessThanOrEqual(10 * MB)
  expect(inspect(full!)!.width).toBeGreaterThan(2000)
}, 60_000)

test('a still picture can be 10,000 by 10,000, or more than 10 MB, and becomes one that can be sent', { timeout: 60_000 }, async () => {
  const art = await preparePicture(file(await flat(10_000)))
  expect(art).toMatchObject({ width: 2000, height: 2000, animated: false, type: 'image/webp' })
  expect(art.bytes.length).toBeLessThan(10 * MB)
  const big = await noise(3000, 3000).png({ compressionLevel: 0 }).toBuffer()
  expect(big.length).toBeGreaterThan(20 * MB)
  const prepared = await preparePicture(file(big))
  expect(prepared).toMatchObject({ width: 2000, height: 2000, animated: false })
  expect(prepared.bytes.length).toBeLessThan(10 * MB)
})

test('a file of more than 100 MB is refused, and says what the limits are', async () => {
  await expect(preparePicture(fileOf(130 * MB, pictureFixture('picture.png')))).rejects.toMatchObject({
    word: 'too_big', message: 'That file is 130 MB. A picture can be at most 100 MB, and a moving one at most 10 MB. Make it smaller, then try again.',
  })
})

test.each(['animation.gif', 'animation.png', 'animation.webp'] as const)('a moving picture of more than 10 MB is refused, and little of it is read: %s', async (name) => {
  const path = fileOf(60 * MB, privatePicture(name))
  Object.assign(growing, { looks: 60 * MB, read: 0, room: 0 })
  try {
    await expect(preparePicture(path)).rejects.toMatchObject({
      word: 'too_big', message: 'That moving picture is 60 MB, and a moving one can be at most 10 MB. Make it smaller or shorter, then try again.',
    })
  } finally {
    growing.looks = 0
  }
  expect([growing.read, growing.room]).toEqual([10 * MB + 1, 10 * MB + 1])
})

test('a moving picture that only shows after 10 MB that it moves is refused too', async () => {
  const gif = Buffer.from(privatePicture('animation.gif'))
  // A comment of 12 MB, in pieces of 255, before the first frame.
  const start = 13 + (gif[10] & 128 ? 3 * (2 << (gif[10] & 7)) : 0)
  const piece = Buffer.concat([Buffer.from([255]), Buffer.alloc(255, 'x')])
  const comment = Buffer.concat([Buffer.from([0x21, 0xfe]), Buffer.concat(Array(48_000).fill(piece)), Buffer.from([0])])
  await expect(preparePicture(file(Buffer.concat([gif.subarray(0, start), comment, gif.subarray(start)])))).rejects.toThrow(/^That moving picture is 11\.\d MB/)
})

test('a small picture takes little memory to read, and a big file that is no picture is not read to its end', async () => {
  const small = file(pictureFixture('picture.png'))
  const film = fileOf(60 * MB, Buffer.from('a film'))
  try {
    Object.assign(growing, { looks: 1000, read: 0, room: 0 })
    await preparePicture(small)
    expect(growing.room).toBeLessThan(MB)
    Object.assign(growing, { looks: 60 * MB, read: 0 })
    await expect(preparePicture(film)).rejects.toMatchObject({ word: 'wrong_kind' })
    expect(growing.read).toBe(10 * MB + 1)
  } finally {
    growing.looks = 0
  }
})

test('of a file that grew while it was looked at, no more than the limit is read', async () => {
  const path = fileOf(130 * MB, pictureFixture('picture.png'))
  Object.assign(growing, { looks: 1000, read: 0 })
  try {
    await expect(preparePicture(path)).rejects.toMatchObject({ word: 'too_big' })
  } finally {
    growing.looks = 0
  }
  expect(growing.read).toBe(100 * MB + 1)
})

test('a big animation is made smaller and still moves', async () => {
  const frames = await Promise.all(['#0055dd', '#ff8800', '#00aa55'].map((background) =>
    sharp({ create: { width: 2400, height: 600, channels: 3, background } }).png().toBuffer()))
  const gif = await sharp(frames, { join: { animated: true } }).gif({ delay: [100, 200, 300], loop: 0 }).toBuffer()
  const prepared = await preparePicture(file(gif))
  expect(prepared).toMatchObject({ animated: true, width: 2000, height: 500 })
  expect((await sharp(prepared.bytes, { animated: true }).metadata())).toMatchObject({ pages: 3, delay: [100, 200, 300] })
})

test('a small picture keeps its size, its see-through parts, and what cannot be seen behind it goes', async () => {
  const bytes = await sharp({ create: { width: 40, height: 20, channels: 4, background: { r: 10, g: 200, b: 90, alpha: 0.5 } } }).png().toBuffer()
  const prepared = await preparePicture(file(Buffer.concat([bytes, Buffer.from('and a film after it')])))
  expect(prepared).toMatchObject({ width: 40, height: 20 })
  expect((await sharp(prepared.bytes).metadata()).hasAlpha).toBe(true)
  expect(Buffer.from(prepared.bytes).toString('latin1')).not.toContain('film')
})

test('what isn’t a PNG, JPEG, WebP or GIF is refused, whatever its name says', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><image href="file:///etc/hosts"/></svg>'
  mkdirSync(join(folder, 'a folder.png'))
  execFileSync('mkfifo', [join(folder, 'pipe.png')])
  const tiff = await noise(20, 20).tiff().toBuffer()
  for (const path of [
    file(pictureFixture('words.png'), 'words.png'), file(Buffer.from(svg), 'drawing.png'), file(tiff, 'picture.png'), file(Buffer.alloc(0)),
    file(Buffer.from('\x89PNG\r\n\x1a\nand nothing else', 'latin1')), join(folder, 'a folder.png'), join(folder, 'pipe.png'),
  ]) {
    await expect(preparePicture(path), path).rejects.toMatchObject({ word: 'wrong_kind' })
  }
  await expect(preparePicture(join(folder, 'not there.png'))).rejects.toMatchObject({ word: 'no_file' })
  // A link is how a Mac spells /tmp, so a picture behind one is fine.
  symlinkSync(file(pictureFixture('picture.png')), join(folder, 'link.png'))
  expect(await preparePicture(join(folder, 'link.png'))).toMatchObject({ width: 16, height: 8 })
})

test('a picture with too many pixels is refused before it fills the memory, and says how many it can have', { timeout: 60_000 }, async () => {
  // One more on each side than fits.
  const bomb = await flat(16_384)
  expect(bomb.length).toBeLessThan(10 * MB)
  await expect(preparePicture(file(bomb))).rejects.toMatchObject({
    word: 'too_many_dots', message: 'That picture has too many pixels. It can have at most 268 million, such as 16,383 by 16,383. Make it smaller, then try again.',
  })
  // It says that each of its frames is 16,000 by 16,000.
  const frames = await Promise.all(['#05d', '#f80', '#0a5'].map((background) => sharp({ create: { width: 20, height: 20, channels: 3, background } }).png().toBuffer()))
  const webp = await sharp(frames, { join: { animated: true } }).webp().toBuffer()
  expect(webp.toString('latin1', 12, 16)).toBe('VP8X')
  webp.writeUIntLE(15_999, 24, 3)
  webp.writeUIntLE(15_999, 27, 3)
  await expect(preparePicture(file(webp))).rejects.toMatchObject({
    word: 'too_many_dots', message: 'That moving picture has too many pixels. All its frames together can have at most 500 million. Make it smaller or shorter, then try again.',
  })
})

test('pictures that come at the same time are made ready one after another, also after one that fails', async () => {
  const paths = [file(await flat(3000)), file(Buffer.from('no picture')), file(await flat(2500)), file(pictureFixture('picture.png'))]
  events.length = 0
  const done = await Promise.allSettled(paths.map((path) => preparePicture(path).finally(() => events.push('end'))))
  expect(done.map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled'])
  expect(events).toEqual(Array(4).fill(['start', 'end']).flat())
})

test('a picture that takes too long says so', async () => {
  // A second in place of the minute, for frames that take a few.
  const { timeout } = sharp.prototype
  const short = vi.spyOn(sharp.prototype, 'timeout').mockImplementation(function (this: Sharp) { return timeout.call(this, { seconds: 1 }) })
  const two = await Promise.all([noise(2400, 1500), flat(2400).then((bytes) => sharp(bytes).resize(2400, 1500))].map(async (one) => (await one).png({ compressionLevel: 0 }).toBuffer()))
  // Two that take turns: the same frame twice becomes one.
  const webp = await sharp(Array(20).fill(two).flat(), { join: { animated: true } }).webp({ quality: 1, effort: 0 }).toBuffer()
  try {
    await expect(preparePicture(file(webp))).rejects.toMatchObject({
      word: 'too_big', message: 'It took too long to make that picture ready for a post. Make it smaller, then try again.',
    })
    expect(short).toHaveBeenCalled()
  } finally {
    short.mockRestore()
  }
}, 60_000)

test('a stop for time is told as that, whichever thread of libvips speaks first', async () => {
  const stopped = 'VipsImage: killed for image "temp-9"'
  const toBuffer = vi.spyOn(sharp.prototype, 'toBuffer')
  try {
    for (const message of [`${stopped}\ntimeout: 0% complete`, stopped]) {
      toBuffer.mockRejectedValueOnce(new Error(message))
      await expect(preparePicture(file(pictureFixture('picture.png'))), message).rejects.toMatchObject({ word: 'too_big' })
    }
  } finally {
    toBuffer.mockRestore()
  }
})
