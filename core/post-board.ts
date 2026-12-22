import { hasVisible } from './text.ts'

// What goes big on a post's coloured board and what reads below it ("The board rule" in the post-unit spec).
export const BOARD = { allWordsMax: 140, sentenceMax: 140, cutMax: 100 } as const

export type PostBoard =
  | { kind: 'pictures'; title: string; below: string }
  | { kind: 'words'; big: string; heading: boolean; below: string }

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
const pieces = (text: string) => [...graphemes.segment(text)].map((part) => part.segment)
// The first run of sentence marks, closing quotes or brackets, then whitespace or the end; or the first line break.
const sentenceEnd = /[.!?…。！？]+["'”’)\]]*(?=\s|$)|(?=\r|\n)/u

export function postBoard(post: { headline: string; body: string; pictures: number }): PostBoard {
  const title = hasVisible(post.headline) ? post.headline.trim() : ''
  const body = post.body.trim()
  if (post.pictures > 0) return { kind: 'pictures', title, below: body }
  if (title) return { kind: 'words', big: title, heading: true, below: body }
  if (pieces(body).length <= BOARD.allWordsMax) return { kind: 'words', big: body, heading: false, below: '' }

  const found = sentenceEnd.exec(body)
  if (found) {
    const sentence = body.slice(0, found.index + found[0].length).trim()
    if (pieces(sentence).length <= BOARD.sentenceMax) {
      return { kind: 'words', big: sentence, heading: false, below: body.slice(found.index + found[0].length).trimStart() }
    }
  }

  const all = pieces(body)
  let cut: number = BOARD.cutMax
  if (!/^\s+$/u.test(all[cut])) {
    for (let at = cut - 1; at > 0; at--) {
      if (/^\s+$/u.test(all[at])) {
        cut = at
        break
      }
    }
  }
  return {
    kind: 'words',
    big: all.slice(0, cut).join('').trimEnd() + '…',
    heading: false,
    below: all.slice(cut).join('').trimStart(),
  }
}
