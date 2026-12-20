import { expect, test } from 'vitest'
import { CHARACTERS, characterName } from './characters.ts'

test('there are twelve characters, each with its own id and name', () => {
  expect(CHARACTERS).toHaveLength(12)
  expect(new Set(CHARACTERS.map((c) => c.id)).size).toBe(12)
  expect(new Set(CHARACTERS.map((c) => c.name)).size).toBe(12)
  for (const { id } of CHARACTERS) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/)
})

test('a character goes by its name', () => {
  expect(characterName(CHARACTERS[3].id)).toBe(CHARACTERS[3].name)
})
