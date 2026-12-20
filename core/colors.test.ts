import { expect, test } from 'vitest'
import { contrastWithWhite, pickColors } from './colors.ts'

function solid(hue: number, light: number) {
  const l = light / 100
  const a = Math.min(l, 1 - l)
  const rgba = [0, 8, 4].map((n) => {
    const k = (n + hue / 30) % 12
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  })
  return Uint8ClampedArray.from(Array.from({ length: 64 }, () => [...rgba, 255]).flat())
}

test('every bar color can carry white text', () => {
  for (let hue = 0; hue < 360; hue += 5) {
    for (const light of [5, 30, 50, 70, 95]) {
      expect(contrastWithWhite(pickColors(solid(hue, light), 8, 8).bar)).toBeGreaterThanOrEqual(4.5)
    }
  }
  expect(contrastWithWhite('#ffffff')).toBe(1)
  expect(contrastWithWhite('#000000')).toBe(21)
})

test('a gray or white screenshot gets a pair from the set of five', () => {
  const pairs = [
    { stage: '#8be3ae', bar: '#0b7f47' }, { stage: '#ffb9d6', bar: '#e0207a' },
    { stage: '#ffe9a0', bar: '#c44a00' }, { stage: '#d3bbff', bar: '#7a35d6' },
    { stage: '#8fe3e1', bar: '#0a7c7a' },
  ]
  for (const shade of [128, 255]) {
    const rgba = Uint8ClampedArray.from(Array.from({ length: 64 }, () => [shade, shade, shade, 255]).flat())
    expect(pairs).toContainEqual(pickColors(rgba, 8, 8))
  }
})

test('the color covering the most area wins over grays, transparency and a smaller color', () => {
  const rgba = new Uint8ClampedArray([
    0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 0, 255, 255, 0, 0, 0, 128, 128, 128, 255,
  ])
  expect(pickColors(rgba, 5, 1)).toEqual(pickColors(solid(240, 50), 8, 8))
})
