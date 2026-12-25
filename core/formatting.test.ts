import { expect, test } from 'vitest'

import { cutMarks, hasMarks, parseFormatting, plainWords } from './formatting.ts'
import { postBoard } from './post-board.ts'

const site = 'https://catbell.app/wiring'
/** The words without their marks, and what is marked in them. */
function read(typed: string) {
  const { text, marks } = parseFormatting(typed)
  return [text, ...marks.map(({ kind, from, to, href }) => [kind, text.slice(from, to), ...href ? [href] : []].join(': '))]
}

test.each<[typed: string, ...read: string[]]>([
  ['Gerald got **early release** today.', 'Gerald got early release today.', 'bold: early release'],
  ['(**now**), “**then**” and **a b**!', '(now), “then” and a b!', 'bold: now', 'bold: then', 'bold: a b'],
  ['Run `npm test` **now**', 'Run npm test now', 'code: npm test', 'bold: now'],
  [`The [wiring guide](${site}) is up`, 'The wiring guide is up', `link: wiring guide: ${site}`],
  ['- one\n- **two**\nthree', '• one\n• two\nthree', 'item: • ', 'item: • ', 'bold: two'],
  // Bold and links can hold each other, or code.
  [`**The [guide](${site})**`, 'The guide', 'bold: The guide', `link: guide: ${site}`],
  [`[The **guide**](${site})`, 'The guide', `link: The guide: ${site}`, 'bold: guide'],
  ['**use `x`**', 'use x', 'bold: use x', 'code: x'],
  [`[\`a[0]\`](${site})`, 'a[0]', `link: a[0]: ${site}`, 'code: a[0]'],
  // Nothing in code is a mark.
  ['`**a** [b](https://c.app)`', '**a** [b](https://c.app)', 'code: **a** [b](https://c.app)'],
  ['**a `b** c` d**', 'a b** c d', 'bold: a b** c d', 'code: b** c'],
  ['x`y`z', 'xyz', 'code: y'],
  ['**太字** **жир** **👩🏽‍💻**', '太字 жир 👩🏽‍💻', 'bold: 太字', 'bold: жир', 'bold: 👩🏽‍💻'],
  [`[a](http://catbell.app/x_(1))`, '[a](http://catbell.app/x_(1))'],
  [`[a](http://CatBell.app/X)`, 'a', 'link: a: http://catbell.app/X'],
])('%j is read as it should be', (typed, ...expected) => {
  expect(read(typed)).toEqual(expected)
  expect(hasMarks(typed)).toBe(expected.length > 1)
})

test.each([
  'src/**/*.ts and lib/**/*.js', '2 ** 3 ** 4', '2 * 3 * 4', 'my_file_name', '*early*', '***all***', '# Not a heading', '-not a list', ' - nor this', '- ',
  '-  two blanks', '* star', '1. one', '**', '****', '** a **', '**a **', '** a**', 'a**b**', '**a**b', '**a**_', '**over\na line**', '`', '``', '`a\nb`', '**open',
  '[a]', '[a]()', '[](https://catbell.app)', '[ ](https://catbell.app)', '[a] (https://catbell.app)', '[a](catbell.app)', '[a\nb](https://catbell.app)',
  '![a](https://catbell.app/x.png)', '[a](javascript:alert(1))', '[a](JaVaScRiPt:alert%281%29)', '[a](data:text/html,<script>)', '[a](mailto:maya@catbell.app)',
  '[a](https://localhost)', '[a](http://127.0.0.1:3000)', '[a](https://printer.local/x)', '[a](https://maya:pass@catbell.app)', '[a](//catbell.app)',
  '[a](https://catbell.app" onclick="x)', '[a](https://catbell.app<b>)', '[a](https://catbell.app\\@evil.app)', '<img src=x onerror=alert(1)>', '&lt;b&gt;',
])('%j stays as typed', (typed) => {
  expect(read(typed)).toEqual([typed])
  expect(hasMarks(typed)).toBe(false)
})

test('a link’s words never name another site than the one it opens', () => {
  const real = 'https://other.site/login'
  for (const words of ['mybank.com', 'https://mybank.com/login', 'www.mybank.com', 'see https://mybank.com now', '**mybank.com**', 'my\u200bbank.com',
    'mybank.com.', '(mybank.com)', 'MyBank．com', '\u202emoc.knabym', '`mybank.com`', 'mybank.com\u00a0']) {
    const { text, marks } = parseFormatting(`Go [${words}](${real}) now`)
    expect(text, words).toBe(`Go ${real} now`)
    expect(marks, words).toEqual([{ kind: 'link', from: 3, to: 3 + real.length, href: real }])
  }
  // The same site, or no site at all.
  for (const words of ['other.site', 'www.other.site/login', 'Next.js', 'notes.txt', 'v2.0', 'e.g. this', 'my bank']) {
    expect(parseFormatting(`[${words}](${real})`).text, words).toBe(words)
  }
  // What is around it keeps its place.
  expect(read(`**a [mybank.com](${real}) b** c`)).toEqual([`a ${real} b c`, `bold: a ${real} b`, `link: ${real}: ${real}`])
})

test('the signs are where they were typed, and the rest is the words', () => {
  const typed = `- **a [b \`c\`](${site})**\n\`d\``
  const { signs, spans } = parseFormatting(typed)
  expect(signs.map(([from, to]) => typed.slice(from, to))).toEqual(['- ', '**', '[', '`', '`', `](${site})`, '**', '`', '`'])
  expect(spans.map(({ kind, start, from, to, end }) => [kind, typed.slice(from, to), typed.slice(start, end)])).toEqual([
    ['bold', `a [b \`c\`](${site})`, `**a [b \`c\`](${site})**`], ['link', 'b `c`', `[b \`c\`](${site})`], ['code', 'c', '`c`'], ['code', 'd', '`d`'],
  ])
})

test('plain words are the words of a formatted post, and any other as typed', () => {
  expect(plainWords({ body: '**a**\n- `b`', formatted: true })).toBe('a\n• b')
  for (const formatted of [false, undefined]) expect(plainWords({ body: '**a**\n- `b`', formatted })).toBe('**a**\n- `b`')
})

test('any 600 characters of marks take no time, and ten times as many about ten times as long', () => {
  const parts = ['**', '*', '**a ', ' **a', '**a** ', '[', ']', '[a', '[a](', '[a](https://', '[a](https://a.b', '`', '``', '`a', '- ', '- \n', '![', '**[`', '[**a](https://a.bc) ',
    '[a](https://a.bc)', '[ ', '(', '**[a](https://a.bc)', '\u200b', '[mybank.com](https://a.bc)', '" **']
  const time = (typed: string) => {
    const began = performance.now()
    for (let i = 0; i < 5; i++) parseFormatting(typed)
    return performance.now() - began
  }
  for (const part of parts) {
    const typed = part.repeat(600).slice(0, 600)
    time(typed)
    expect(time(typed), part).toBeLessThan(100)
    // It takes some 50. Reading each part again for every sign before it would take minutes.
    expect(time(part.repeat(200_000 / part.length)), part).toBeLessThan(2000)
  }
})

test('any mix of marks keeps every letter, in order', () => {
  const parts = ['**', '`', '[', ']', '(', ')', '](https://a.bc)', ' ', '\n', '- ', 'a', 'é', '!', '.', '👩🏽‍💻', '_', '/']
  let seed = 7
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  for (let round = 0; round < 3000; round++) {
    const typed = Array.from({ length: 24 }, () => parts[next(parts.length)]).join('')
    const { text, marks, signs, spans } = parseFormatting(typed)
    let kept = '', at = 0
    for (const [from, to] of signs) {
      expect(from, typed).toBeGreaterThanOrEqual(at)
      kept += typed.slice(at, from)
      at = to
    }
    expect(text.replace(/• /g, ''), typed).toBe(kept + typed.slice(at))
    for (const { from, to } of marks) expect(from < to && to <= text.length && !text.slice(from, to).includes('\n'), typed).toBe(true)
    // One lies in the other or beside it, never across its end.
    for (const a of spans) for (const b of spans) expect(a.start < b.start && b.start < a.end && a.end < b.end, typed).toBe(false)
  }
})

test('marks are cut with the words, and a bullet only starts its item', () => {
  const { marks } = parseFormatting('- a **b c** d')
  expect(cutMarks(marks, 0, 5)).toEqual([{ kind: 'item', from: 0, to: 2 }, { kind: 'bold', from: 4, to: 5 }])
  expect(cutMarks(marks, 5, 9)).toEqual([{ kind: 'bold', from: 0, to: 2 }])
  expect(cutMarks(marks, 1, 9)).toEqual([{ kind: 'bold', from: 3, to: 6 }])
})

const board = (body: string, more: object = {}) => postBoard({ headline: '', body, pictures: 0, formatted: true, ...more })
const marked = (text: string, marks: { from: number; to: number }[]) => marks.map(({ from, to }) => text.slice(from, to))

test('the board rule counts and cuts the words, never the marks', () => {
  // 140 letters are all big, whatever their marks take.
  const all = board('**' + 'a'.repeat(70) + `** [${'b'.repeat(69)}](${site})`)
  expect(all).toMatchObject({ kind: 'words', big: 'a'.repeat(70) + ' ' + 'b'.repeat(69), below: '' })
  expect(all.marks!.big).toMatchObject([{ kind: 'bold', from: 0, to: 70 }, { kind: 'link', from: 71, to: 140, href: site }])
  expect(all.marks!.below).toEqual([])

  const sentence = board('  It is **out.** ' + '**Now** more. '.repeat(14))
  if (sentence.kind !== 'words') throw new Error('words')
  expect(sentence.big).toBe('It is out.')
  expect(marked(sentence.big, sentence.marks!.big)).toEqual(['out.'])
  expect(marked(sentence.below, sentence.marks!.below)).toEqual(Array(14).fill('Now'))

  // Bold over the cut is bold on both sides, and the "…" isn't part of it.
  const cut = board('**' + 'word '.repeat(40).trim() + '**')
  if (cut.kind !== 'words') throw new Error('words')
  expect(cut.big.endsWith('word…')).toBe(true)
  expect(cut.marks).toEqual({
    big: [{ kind: 'bold', from: 0, to: cut.big.length - 1 }], below: [{ kind: 'bold', from: 0, to: cut.below.length }],
  })

  const list = board('What’s new:\n' + '- another **thing**\n'.repeat(12))
  if (list.kind !== 'words') throw new Error('words')
  expect(list.big).toBe('What’s new:')
  expect(marked(list.below, list.marks!.below).slice(0, 2)).toEqual(['• ', 'thing'])
})

test('under a headline or pictures, all the words and their marks read below', () => {
  for (const more of [{ headline: '**Not** bold' }, { pictures: 1 }]) {
    const { below, marks } = board(' **a** b ', more)
    expect(below).toBe('a b')
    expect(marks).toEqual({ big: [], below: [{ kind: 'bold', from: 0, to: 1 }] })
  }
  expect(board('b', { headline: '**Not** bold' })).toMatchObject({ big: '**Not** bold' })
})

test('without the choice, a post’s board is as it always was', () => {
  const body = '**a** `b`\n- c'
  for (const formatted of [false, undefined]) {
    expect(postBoard({ headline: '', body, pictures: 0, formatted })).toStrictEqual({ kind: 'words', big: body, heading: false, below: '' })
  }
})
