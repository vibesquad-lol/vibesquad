import { postColors } from './colors.ts'

const layouts = ['left', 'center', 'right'] as const
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })

export function wordsCard(id: string, headline: string) {
  let hash = 2166136261
  for (const character of id) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619) >>> 0
  }
  const lines = headline.split(/\r\n?|\n/)
  const characters = [...graphemes.segment(headline)].length
  let longestWord = 1
  for (const line of lines) {
    for (const word of line.split(/\s+/u)) {
      const length = [...graphemes.segment(word)].length
      if (length <= 14) longestWord = Math.max(longestWord, length)
    }
  }

  return {
    layout: layouts[hash % layouts.length],
    colors: postColors[Math.floor(hash / layouts.length) % postColors.length],
    // The board has about 520px of usable width at full size. Allow 1.1em per grapheme.
    size: Math.max(16, Math.min(150, Math.round(370 / Math.sqrt(Math.max(1, characters))), Math.floor(520 / (1.1 * longestWord)))),
    lines,
  }
}
