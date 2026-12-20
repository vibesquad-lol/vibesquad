import { expect, test } from 'vitest'
import { handleIdeas, handleProblem, RESERVED_HANDLES, suggestHandle } from './handles.ts'

test.each([
  ['ab', 'short'],
  ['a'.repeat(21), 'long'],
  ['Maya', 'characters'],
  ['a--b', 'characters'],
  ['-ab', 'characters'],
  ['ab-', 'characters'],
  ['ma_ya', 'characters'],
  ['maya\n', 'characters'],
  ['projects', 'reserved'],
  ['connect', 'reserved'],
  ['privacy', 'reserved'],
  ['terms', 'reserved'],
  ['maya-k', null],
  ['abc', null],
  ['a'.repeat(20), null],
])('%s is %s', (handle, want) => expect(handleProblem(handle)).toBe(want))

test.each(['feed', 'explore', 'team', 'security', 'official', 'staff', 'status', 'blog', 'download', 'install', 'legal', 'contact',
  'home', 'vibesquad-support'])('%s is ours', (handle) => expect(handleProblem(handle)).toBe('reserved'))

test('every reserved handle is one someone could otherwise have', () => {
  for (const handle of RESERVED_HANDLES) expect(handle).toMatch(/^(?=.{3,20}$)[a-z0-9]+(-[a-z0-9]+)*$/)
})

test.each([
  ['mayakim', 'mayakim'],
  ['Maya Kim', 'maya-kim'],
  ['Zoë Müller', 'zoe-muller'],
  ['  --Maya__K.  ', 'maya-k'],
  ['Wolfeschlegelstein Hausen', 'wolfeschlegelstein-h'],
  ['nineteen-characters x', 'nineteen-characters'],
  ['Al', ''],
  ['Settings', ''],
  ['مايا', ''],
  ['', ''],
  [undefined, ''],
])('%s suggests "%s"', (name, want) => {
  const handle = suggestHandle(name)
  expect(handle).toBe(want)
  if (handle) expect(handleProblem(handle)).toBeNull()
})

test('handle ideas include valid alternatives for both the name and the taken handle', () => {
  const handle = 'a'.repeat(20)
  const ideas = handleIdeas('Zoë Kim', handle)
  expect(ideas).toContain('zoe-kim')
  expect(ideas).toContain(`${'a'.repeat(18)}-2`)
  expect(ideas).not.toContain(handle)
  expect(ideas.length).toBeLessThanOrEqual(9)
  expect(ideas.every((idea) => handleProblem(idea) === null)).toBe(true)
  expect(handleIdeas('Settings', 'plants')).toEqual(['plants-2', 'plants-3', 'plants-4', 'plants-5'])
})
