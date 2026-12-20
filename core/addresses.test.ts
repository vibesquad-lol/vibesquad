import { expect, test } from 'vitest'
import { isProjectSlug, slugIdeas, toSlug } from './addresses.ts'

test('a name makes a lowercase address when it has usable letters', () => {
  expect(toSlug('Plant Parole!')).toBe('plant-parole')
  expect(toSlug('Café ☕')).toBe('cafe')
  expect(toSlug('日本')).toBe('')
  expect(toSlug('A'.repeat(59) + ' BC')).toBe('a'.repeat(59))
})

test('ideas give three distinct, valid alternatives, including for New and long names', () => {
  for (const name of ['Plant Parole!', 'New', 'a'.repeat(60)]) {
    const ideas = slugIdeas(name, 'maya')
    expect(new Set(ideas).size).toBe(3)
    expect(ideas.every(isProjectSlug)).toBe(true)
    expect(ideas).not.toContain(toSlug(name))
  }
  expect(slugIdeas('日本', 'maya')).toEqual([])
  expect(slugIdeas('Plants', 'maya', 5).at(-1)).toBe('plants-maya-5')
})
