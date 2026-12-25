import { tidyLink } from './links.ts'
import { hasVisible, INVISIBLE } from './text.ts'

// The four marks a post's words can have: **bold**, `code`, [words](https://…) and lines that start with "- ". What
// isn't exactly a mark is text, as typed, and nothing here makes HTML: the answer is plain words and places in them.

export type Mark = {
  /** `item` is the "• " that starts a line of a list. */
  kind: 'bold' | 'code' | 'link' | 'item'
  /** In the plain words. */
  from: number
  to: number
  href?: string
}
/** A mark in the typed text: its words are from `from` to `to`, and with their signs from `start` to `end`. */
export type Span = { kind: 'bold' | 'code' | 'link'; start: number; from: number; to: number; end: number }
export type Formatting = {
  /** The words without their signs. */
  text: string
  marks: Mark[]
  /** Which parts of the typed text are signs, in order. */
  signs: [from: number, to: number][]
  spans: Span[]
}

// Neither part can run past the next bracket, so all of a line's tries together read it about twice.
const links = /\[([^[\]]*)\]\((https?:\/\/[^\s()<>"`]+)\)/gi
const beforeBold = /[\s([{"'“‘«„]/
const afterBold = /[\p{L}\p{N}*_/]/u

/** The code in a line: between two backticks, with something there. */
function codeIn(line: string): Span[] {
  const found: Span[] = []
  for (let start = line.indexOf('`'); start >= 0;) {
    const to = line.indexOf('`', start + 1)
    if (to < 0) break
    if (to > start + 1) found.push({ kind: 'code', start, from: start + 1, to, end: to + 1 })
    start = to > start + 1 ? line.indexOf('`', to + 1) : to
  }
  return found
}

/** The same line, with nothing to find in these parts. Beside a sign, a backtick counts as neither a blank nor a letter. */
function without(line: string, spans: Span[]): string {
  let left = '', at = 0
  for (const { start, end } of spans) {
    left += line.slice(at, start) + '`'.repeat(end - start)
    at = end
  }
  return left + line.slice(at)
}

/** Each opening goes with the first closing after it. Both only move forward, so this reads the part once. */
function boldIn(line: string, start: number, end: number): Span[] {
  const found: Span[] = []
  const opens = (at: number) => line.startsWith('**', at) && (at === start || beforeBold.test(line[at - 1])) &&
    at + 2 < end && !/[\s*]/.test(line[at + 2])
  const closes = (at: number) => line.startsWith('**', at) && !/[\s*]/.test(line[at - 1]) &&
    (at + 2 >= end || !afterBold.test(String.fromCodePoint(line.codePointAt(at + 2)!)))
  let to = start
  for (let at = start; at + 5 <= end; at++) {
    if (!opens(at)) continue
    to = Math.max(to, at + 3)
    while (to + 2 <= end && !closes(to)) to++
    if (to + 2 > end) break
    found.push({ kind: 'bold', start: at, from: at + 2, to, end: to + 2 })
    at = to + 1
  }
  return found
}

const unseen = new RegExp(`[${INVISIBLE.map(([from, to]) => `\\u{${from.toString(16)}}-\\u{${to.toString(16)}}`).join('')}]`, 'gu')
const turnsAround = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/
/** Endings that no site's name has: Next.js is a thing's name. */
const fileName = /^[^/]*\.(?:[cm]?[jt]sx?|json|html?|css|txt|ya?ml|toml|php|exe)$/i
const siteOf = (link: string) => /^https?:\/\/([^/?#]*)/i.exec(link)![1].toLowerCase().replace(/^www\./, '')

/** Whether a link's words are an address, or have one in them, of another site than it opens. */
function misleads(words: string, href: string): boolean {
  if (turnsAround.test(words)) return true
  const parts = words.split(/\s+/).map((part) => part.replace(unseen, '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}/]+$/gu, '')).filter(Boolean)
  return parts.some((part) => {
    if (!/^(?:https?:\/\/|www\.)/i.test(part) && (parts.length > 1 || fileName.test(part))) return false
    const named = tidyLink(part)
    return !!named && siteOf(named) !== siteOf(href)
  })
}

function readLine(line: string, start: number, at: number, out: Formatting) {
  const code = codeIn(line)
  const noCode = without(line, code)
  const found: (Span & { href: string; hides: boolean })[] = []
  for (const { 0: match, 1: words, 2: address, index } of noCode.slice(start).matchAll(links)) {
    const begin = start + index
    const link = tidyLink(address)
    if (!link || line[begin - 1] === '!' || !hasVisible(line.slice(begin + 1, begin + 1 + words.length))) continue
    const href = /^http:/i.test(address) ? 'http' + link.slice(5) : link
    found.push({ kind: 'link', start: begin, from: begin + 1, to: begin + 1 + words.length, end: begin + match.length, href, hides: false })
  }
  const bold = [...boldIn(without(noCode, found), start, line.length), ...found.flatMap(({ from, to }) => boldIn(noCode, from, to))]
  const spans: (Span & { href?: string; hides?: boolean })[] = [...code, ...found, ...bold].sort((a, b) => a.start - b.start || b.end - a.end)
  const signs = spans.flatMap(({ start, from, to, end }): [number, number][] => [[start, from], [to, end]]).sort((a, b) => a[0] - b[0])

  // Where each typed letter went in the plain words.
  const place = new Array<number>(line.length + 1)
  let next = 0, link = 0
  let typed = start
  while (typed < line.length) {
    const here = found[link]
    if (here && typed === here.from) {
      link++
      let words = '', from = here.from, after = next
      for (; signs[after][0] < here.to; after++) {
        words += line.slice(from, signs[after][0])
        from = signs[after][1]
      }
      if (misleads(words + line.slice(from, here.to), here.href)) {
        here.hides = true
        place.fill(out.text.length, here.from, here.to)
        out.text += here.href
        typed = here.to
        next = after
        continue
      }
    }
    if (signs[next]?.[0] === typed) {
      const [, close] = signs[next++]
      place.fill(out.text.length, typed, close)
      typed = close
    } else {
      place[typed] = out.text.length
      out.text += line[typed++]
    }
  }
  place[line.length] = out.text.length

  let hidden = 0
  for (const { kind, start, from, to, end, href, hides } of spans) {
    out.spans.push({ kind, start: at + start, from: at + from, to: at + to, end: at + end })
    // The marks on words that aren't shown.
    if (start < hidden) continue
    if (hides) hidden = to
    out.marks.push({ kind, from: place[from], to: place[to], ...href && { href } })
  }
  for (const [from, to] of signs) out.signs.push([at + from, at + to])
}

/** What the typed text says. The time it takes grows with the text's length and no faster. */
export function parseFormatting(typed: string): Formatting {
  const out: Formatting = { text: '', marks: [], signs: [], spans: [] }
  let at = 0
  for (const line of typed.split('\n')) {
    if (at) out.text += '\n'
    const item = /^- \S/.test(line)
    if (item) {
      out.signs.push([at, at + 2])
      out.marks.push({ kind: 'item', from: out.text.length, to: out.text.length + 2 })
      out.text += '• '
    }
    readLine(line, item ? 2 : 0, at, out)
    at += line.length + 1
  }
  return out
}

/** Whether anything in the text would be read as a mark. */
export const hasMarks = (typed: string) => parseFormatting(typed).signs.length > 0

/** A post's words as people read them, wherever they can't be formatted. */
export const plainWords = ({ body, formatted }: { body: string; formatted?: boolean }) => formatted ? parseFormatting(body).text : body

/** The marks of a part of the words, counted from where it starts. A mark cut in two is on both sides. */
export const cutMarks = (marks: Mark[], start: number, end: number): Mark[] => marks.flatMap((mark) => {
  const from = Math.max(mark.from, start), to = Math.min(mark.to, end)
  if (from >= to || (mark.kind === 'item' && mark.from < start)) return []
  return [{ ...mark, from: from - start, to: to - start }]
})
