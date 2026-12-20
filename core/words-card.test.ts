import { expect, test, vi } from 'vitest'

import { theme } from '../site/src/theme.ts'
import { contrastWithWhite, postColors } from './colors.ts'
import { wordsCard } from './words-card.ts'

test('grapheme segmentation uses the same explicit locale on the server and browser', async () => {
  using segmenter = vi.spyOn(Intl, 'Segmenter')
  vi.resetModules()
  await import('./words-card.ts')
  expect(segmenter).toHaveBeenCalledWith('en', { granularity: 'grapheme' })
})

test.each(postColors)('white on $bar and $stage on ink meet 4.5:1', ({ bar, stage }) => {
  expect(contrastWithWhite(bar)).toBeGreaterThanOrEqual(4.5)
  expect(contrastWithWhite(theme.color.ink) / contrastWithWhite(stage)).toBeGreaterThanOrEqual(4.5)
})

test('the same post always gets the same card, and 50 posts use every layout', () => {
  const cards = Array.from({ length: 50 }, (_, i) => wordsCard(`post-${i}`, 'One missing comma.'))
  expect(cards).toEqual(cards.map((_, i) => wordsCard(`post-${i}`, 'One missing comma.')))
  expect(cards.map(({ layout, colors }) => ({ layout, colors }))).toEqual(
    cards.map((_, i) => {
      const { layout, colors } = wordsCard(`post-${i}`, 'Some more words for the same post.')
      return { layout, colors }
    }),
  )
  expect(new Set(cards.map(({ layout }) => layout)).size).toBe(3)
  expect(new Set(cards.map(({ colors }) => colors))).toEqual(new Set(postColors))
})

test.each(['A'.repeat(80), '👩🏽‍💻🎉', 'أضفت عدادًا للمشروع'])('keeps the full text of %s', (text) => {
  expect(wordsCard('post', text).lines.join('\n')).toBe(text)
})

test('sizes two emoji as two visible characters and allows short type up to 150px', () => {
  expect(wordsCard('post', '👩🏽‍💻🎉').size).toBe(wordsCard('post', 'Hi').size)
  expect(wordsCard('post', '👩🏽‍💻🎉').size).toBe(150)
})

test('a 14-letter word limits the size so it fits the board', () => {
  expect(wordsCard('post', 'W'.repeat(14)).size).toBeLessThanOrEqual(37)
})

test('sizes type from the whole headline area, including across lines', () => {
  expect(wordsCard('post', 'The soup is ready for Friday.').size).toBe(67)
  expect(wordsCard('post', 'One two three four five').size).toBe(77)
  expect(wordsCard('post', 'One two three\nfour five').size).toBe(77)
})
