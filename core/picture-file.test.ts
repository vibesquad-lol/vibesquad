import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import * as pictureFile from './picture-file.ts'
import { largePng, privatePicture } from '../test/fixtures/private-picture.ts'

const { inspect } = pictureFile

const fixture = (name: string) => readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url))

test('inspect finds the place a photo was taken, and text files named .png', () => {
  expect(inspect(fixture('location.jpg'))).toMatchObject({ type: 'image/jpeg', hasPrivateData: true })
  expect(inspect(fixture('words.png'))).toBeNull()
})

test.each([
  ['picture.jpg', 'jpeg', false], ['picture.png', 'png', false], ['picture.gif', 'gif', false],
  ['picture.webp', 'webp', false], ['animation.gif', 'gif', true], ['animation.webp', 'webp', true],
  ['animation.png', 'png', true],
])('inspect walks %s to its exact end', (name, type, animated) => {
  const picture = fixture(name)
  expect(inspect(picture)).toEqual({ type: `image/${type}`, width: 16, height: 8, animated, hasPrivateData: false })
  for (let end = 0; end < picture.length; end++) expect(inspect(picture.subarray(0, end))).toBeNull()
  expect(inspect(Buffer.concat([picture, Buffer.from([0])]))).toBeNull()
})

test('inspect finds private data in a JPEG segment after the scan', () => {
  const picture = fixture('picture.jpg')
  const exif = fixture('location.jpg')
  const end = 4 + exif.readUInt16BE(4)
  const late = Buffer.concat([picture.subarray(0, -2), exif.subarray(2, end), picture.subarray(-2)])
  expect(inspect(late)?.hasPrivateData).toBe(true)
})

test.each(['safari-canvas.jpg', 'safari-canvas.png', 'location.jpg'])('cleanPicture removes EXIF from %s', (name) => {
  const original = fixture(name)
  const before = inspect(original)
  expect(before?.hasPrivateData).toBe(true)
  const cleaned = pictureFile.cleanPicture(original)
  expect(inspect(cleaned)).toEqual({ ...before, hasPrivateData: false })
  expect(inspect(original)).toEqual(before)
})

test.each(['animation.gif', 'animation.png', 'animation.webp'] as const)(
  'cleanPicture keeps the animation and removes private data from %s', (name) => {
    const original = privatePicture(name)
    expect(inspect(original)).toMatchObject({ animated: true, hasPrivateData: true })
    expect(pictureFile.cleanPicture(original)).toEqual(new Uint8Array(fixture(name)))
  },
)

test('cleanPicture preserves the JPEG scan and refuses unreadable containers', () => {
  const picture = fixture('picture.jpg')
  const comment = Buffer.from([0xff, 0xff, 0xfe, 0, 5, 65, 66, 67])
  const late = Buffer.concat([picture.subarray(0, -2), comment, picture.subarray(-2)])
  expect(pictureFile.cleanPicture(late)).toEqual(new Uint8Array(picture))
  const truncated = late.subarray(0, -1)
  expect(inspect(pictureFile.cleanPicture(truncated))).toBeNull()
})

test('inspect limits the total pixels as well as either side', () => {
  expect(inspect(largePng(10000, 5000))).toMatchObject({ width: 10000, height: 5000 })
  expect(inspect(largePng(10000, 5001))).toBeNull()
  expect(inspect(largePng(12001, 1))).toBeNull()
})

test('the animation probe ignores a WebP still trailer and detects animations with trailers', () => {
  const trailer = Buffer.from('ANMF\0\0\0\0')
  expect(pictureFile.pictureAnimation(Buffer.concat([fixture('picture.webp'), trailer]))).toBe(false)
  for (const name of ['animation.webp', 'animation.png', 'animation.gif']) {
    const bytes = Buffer.concat([fixture(name), trailer])
    expect(pictureFile.pictureAnimation(bytes)).toBe(true)
    expect(inspect(bytes)).toBeNull()
  }
})

test.each([
  [0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\x01\x01abc')],
  [0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\x01')],
  ...[0xc8, 0xde, 0xdf, 0xf0, 0xfd].map((marker) => [marker, Buffer.from('private')] as const),
] as const)('cleanPicture strips private JPEG segment %i', (marker, payload) => {
  const picture = fixture('picture.jpg')
  const header = Buffer.from([0xff, marker, 0, payload.length + 2])
  const original = Buffer.concat([picture.subarray(0, 2), header, payload, picture.subarray(2)])
  expect(inspect(original)?.hasPrivateData).toBe(true)
  expect(pictureFile.cleanPicture(original)).toEqual(new Uint8Array(picture))
})

test.each([
  [2000, 1293, 3456, 2234, true], [1293, 2000, 2234, 3456, true], [2000, 39, 5120, 100, true],
  [2000, 2000, 5119, 5120, true], [2000, 1000, 5120, 2560, true],
  [2000, 1293, 2234, 3456, false], [2000, 1293, 3456, 2000, false], [2000, 1293, 2000, 1293, false],
  [2000, 1000, 1000, 500, false], [2000, 1000, 5121, 2560, false],
])('isFullOf: %i×%i and %i×%i', (width, height, fullWidth, fullHeight, answer) => {
  expect(pictureFile.isFullOf({ width, height }, { width: fullWidth, height: fullHeight })).toBe(answer)
})
