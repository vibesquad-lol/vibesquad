import { expect, test } from 'vitest'
import { convertedLinks, links } from '../test/fixtures/links.ts'
import { cleanLink } from './links.ts'

test.each([...links, ...convertedLinks])('%j becomes %j', (typed, kept) => {
  expect(cleanLink(typed)).toBe(kept)
})

test.each(['', ' \u00a0', 'x\uff0elocalhost', 'bücher.de:65536', 'bü%63her.de'])('refuses %j', (typed) => {
  expect(cleanLink(typed)).toBeNull()
})

test('a tidy link stays the same', () => {
  for (const [, kept] of [...links, ...convertedLinks]) if (kept) expect(cleanLink(kept)).toBe(kept)
})
