import { writeFileSync, mkdirSync, symlinkSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, expect, test, vi } from 'vitest'
import { contrastWithWhite, inspect } from '@vibesquad/core'
import { preparePicture } from '../src/picture.ts'
import { pictureFixture, privatePicture } from './fixtures/private-picture.ts'
import { removeTemporaryFolders, temporaryFolder } from './home.ts'

afterAll(removeTemporaryFolders)

/** Makes a file look smaller than it is, as one does that is still being written, and counts what is read of it. */
const growing = { looks: 0, read: 0 }
vi.mock(import('node:fs/promises'), async (original) => {
  const real = await original()
  const open: typeof real.open = async (...args) => {
    const file = await real.open(...args)
    if (!growing.looks) return file
    return new Proxy(file, {
      get(_target, name) {
        if (name === 'stat') return async () => Object.assign(await file.stat(), { size: growing.looks })
        if (name === 'readFile') return async () => { const all = await file.readFile(); growing.read += all.length; return all }
        if (name === 'read') return async (...how: [Buffer, number, number, number | null]) => {
          const part = await file.read(...how)
          growing.read += part.bytesRead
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
const noise = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 60 } } })

test('a photo loses its location and is at most 2000px; an animation stays animated; a 12 MB file says why not', async () => {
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

  await expect(preparePicture(file(Buffer.concat([pictureFixture('picture.png'), Buffer.alloc(12 * 1024 * 1024)]))))
    .rejects.toThrow('12 MB')
})

test('of a file that grew while it was looked at, no more than the limit is read', async () => {
  const path = file(Buffer.concat([pictureFixture('picture.png'), Buffer.alloc(30 * 1024 * 1024)]))
  Object.assign(growing, { looks: 1000, read: 0 })
  try {
    await expect(preparePicture(path)).rejects.toMatchObject({ word: 'too_big' })
  } finally {
    growing.looks = 0
  }
  expect(growing.read).toBe(10 * 1024 * 1024 + 1)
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

test('a picture with more dots than a screen could show is refused before it fills the memory', async () => {
  const bomb = await sharp({ create: { width: 12_000, height: 12_000, channels: 3, background: '#fff' }, limitInputPixels: false }).png().toBuffer()
  expect(bomb.length).toBeLessThan(2 * 1024 * 1024)
  await expect(preparePicture(file(bomb))).rejects.toMatchObject({ word: 'too_many_dots' })
})
