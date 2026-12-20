import { expect, test } from 'vitest'
import { nextParam, safeNext } from './paths.ts'

test.each([
  ['/maya', '/maya'],
  ['/maya?tab=projects#first', '/maya?tab=projects#first'],
  ['//evil.example', '/'],
  ['https://evil.example', '/'],
  ['/\\evil.example', '/'],
  ['/\t/evil.example', '/'],
  ['/\n/evil.example', '/'],
  ['/x/..//evil.example', '/'],
  ['/.//evil.example', '/'],
  ['javascript:alert(1)', '/'],
  ['maya', '/'],
  ['', '/'],
  [undefined, '/'],
  [['/maya', '//evil.example'], '/'],
])('after sign-in, %j goes to %s', (path, want) => expect(safeNext(path)).toBe(want))

test.each(['/sign-in', '/sign-in?next=/sign-in', '/auth/callback?error=x', '/welcome'])(
  'after sign-in, nobody is sent back to %s',
  (path) => expect(safeNext(path)).toBe('/'),
)

test('an address survives being decoded once more than it was encoded', () => {
  const next = `/connect?${new URLSearchParams({ name: '100% & + #', state: 'x' })}`
  expect(decodeURIComponent(nextParam(next))).toBe(next)
  expect(nextParam('/maya')).toBe('/maya')
})
