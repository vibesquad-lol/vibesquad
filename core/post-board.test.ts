import { expect, test } from 'vitest'

import { postBoard } from './post-board.ts'

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
const count = (text: string) => [...graphemes.segment(text)].length
const words = (body: string, headline = '') => postBoard({ headline, body, pictures: 0 })

test('pictures: the title above, the words below', () => {
  expect(postBoard({ headline: 'Hi', body: 'Words', pictures: 2 })).toEqual({ kind: 'pictures', title: 'Hi', below: 'Words' })
  expect(postBoard({ headline: '   ', body: 'Words', pictures: 1 })).toEqual({ kind: 'pictures', title: '', below: 'Words' })
})

test('a title goes big, the words read below', () => {
  expect(words('It shows water.', 'New dashboard')).toEqual({ kind: 'words', big: 'New dashboard', heading: true, below: 'It shows water.' })
})

test('short words are all big', () => {
  expect(words('A'.repeat(140))).toEqual({ kind: 'words', big: 'A'.repeat(140), heading: false, below: '' })
  expect(words('  short  ')).toEqual({ kind: 'words', big: 'short', heading: false, below: '' })
})

test('the first sentence goes big', () => {
  const rest = 'It texts you. '.repeat(12)
  const board = words('Shipped the water meter. ' + rest)
  expect(board).toEqual({ kind: 'words', big: 'Shipped the water meter.', heading: false, below: rest.trim() })
})

test('? ! … and a closing quote end a sentence', () => {
  expect(words('Done?! ' + 'More words here. '.repeat(12))).toMatchObject({ big: 'Done?!' })
  expect(words('Done… ' + 'More words here. '.repeat(12))).toMatchObject({ big: 'Done…' })
  expect(words('She said “done.” ' + 'More words here. '.repeat(12))).toMatchObject({ big: 'She said “done.”' })
})

test('a line break ends a sentence', () => {
  const board = words('Shipped it\n' + 'Now the plants text you. '.repeat(8))
  expect(board).toMatchObject({ big: 'Shipped it' })
  expect(board.kind === 'words' && board.below.startsWith('Now the plants')).toBe(true)
})

test('a dot not followed by whitespace does not end a sentence', () => {
  const board = words('v1.2 is out with ' + 'more words '.repeat(20))
  expect(board.kind === 'words' && board.big.endsWith('…')).toBe(true)
})

test('a first sentence past 140 letters is cut at a whole word', () => {
  const body = 'word '.repeat(40).trim()
  const board = words(body)
  if (board.kind !== 'words') throw new Error('words')
  expect(board.big.endsWith('…')).toBe(true)
  const head = board.big.slice(0, -1)
  expect(count(head)).toBeLessThanOrEqual(100)
  expect(head.endsWith('word')).toBe(true)
  expect(head + ' ' + board.below).toBe(body)
})

test('no space within 100 letters cuts at 100', () => {
  expect(words('A'.repeat(141))).toMatchObject({ big: 'A'.repeat(100) + '…', below: 'A'.repeat(41) })
})

test('graphemes are never split', () => {
  const dev = '👩🏽‍💻'
  expect(words(dev.repeat(140))).toMatchObject({ big: dev.repeat(140), below: '' })
  expect(words(dev.repeat(141))).toMatchObject({ big: dev.repeat(100) + '…', below: dev.repeat(41) })
  const arabic = 'مرحبا بالعالم '.repeat(15).trim()
  const board = words(arabic)
  if (board.kind !== 'words') throw new Error('words')
  expect(board.big.endsWith('…')).toBe(true)
  expect(board.big.slice(0, -1) + ' ' + board.below).toBe(arabic)
})

test('nothing at all', () => {
  expect(postBoard({ headline: '', body: '', pictures: 0 })).toEqual({ kind: 'words', big: '', heading: false, below: '' })
})
