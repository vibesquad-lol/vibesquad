export const NAME_MAX = 50
export const BIO_MAX = 160

/**
 * Characters that show nothing by themselves: Unicode's blanks, controls and "default ignorable" ones, and the empty
 * Braille cell. Some are needed between others, as in joined emoji and Persian, so they are only refused alone.
 * The database keeps the same list in has_visible_text, and a test compares the two.
 */
export const INVISIBLE: [from: number, to: number][] = [
  [0x0000, 0x0020], [0x007f, 0x00a0], [0x00ad, 0x00ad], [0x034f, 0x034f], [0x061c, 0x061c], [0x115f, 0x1160],
  [0x1680, 0x1680], [0x17b4, 0x17b5], [0x180b, 0x180f], [0x2000, 0x200f], [0x2028, 0x202f], [0x205f, 0x206f],
  [0x2800, 0x2800], [0x3000, 0x3000], [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0],
  [0xfff0, 0xfffb], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0000, 0xe0fff],
]

export const hasVisible = (text: string) =>
  Array.from(text, (character) => character.codePointAt(0)!).some(
    (code) => !INVISIBLE.some(([from, to]) => from <= code && code <= to),
  )

/**
 * One line of text the database will take: no control characters, no doubled spaces, at most `max` characters.
 * Text with nothing to see in it becomes ''.
 */
export function tidy(text: string, max: number): string {
  // The second half is what hides or reverses the text around it. The database refuses the same characters.
  const oneLine = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/ +/g, ' ')
  const short = Array.from(oneLine.trim()).slice(0, max).join('').trim()
  return hasVisible(short) ? short : ''
}
