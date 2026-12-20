import { expect, test } from 'vitest'
import { hasVisible, INVISIBLE, tidy } from './text.ts'

test.each([
  ['  Maya Kim ', 'Maya Kim'],
  ['Maya\nKim', 'Maya Kim'],
  ['Maya\u0000\u202e  Kim', 'Maya Kim'],
  ['مايا', 'مايا'],
  ['👩‍👩‍👧', '👩‍👩‍👧'],
  ['\u0007', ''],
])('%j is kept as %j', (text, want) => expect(tidy(text, 50)).toBe(want))

test('long text is cut between characters, never inside one', () => {
  expect(tidy('🌱'.repeat(60), 50)).toBe('🌱'.repeat(50))
  expect(tidy('abc def', 4)).toBe('abc')
})

test.each(['\u200b', '\u2060', '\u200f', '\u3164', '\u00ad', '\u00a0', '\u200b\u00a0 \u3164\u2060'])(
  '%j shows nothing, so it is no text at all',
  (text) => expect(tidy(text, 50)).toBe(''),
)

test.each(['👨‍👩‍👧‍👦', 'می‌خواهم', '김민준', 'محمد علي', '山田　太郎', 'Zoë'])('%s is kept exactly as typed', (name) =>
  expect(tidy(name, 50)).toBe(name),
)

test('every character that Unicode says is blank or unseen counts as invisible', () => {
  const unseen = /[\p{Default_Ignorable_Code_Point}\p{White_Space}\p{Cc}]/u
  const missed = []
  for (let code = 0; code <= 0x10ffff; code++) {
    if (code >= 0xd800 && code <= 0xdfff) continue
    const character = String.fromCodePoint(code)
    if (unseen.test(character) && hasVisible(character)) missed.push(code.toString(16))
  }
  expect(missed).toEqual([])
  for (const [from, to] of INVISIBLE) expect(from).toBeLessThanOrEqual(to)
})
