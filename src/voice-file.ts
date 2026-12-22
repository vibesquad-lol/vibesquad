import { readFileSync, statSync } from 'node:fs'
import { tidy } from '@vibesquad/core'
import { kindOf } from './folder.ts'
import { withoutKeys } from './log.ts'
import { places } from './places.ts'

// The text of ~/.vibesquad/voice.txt. It's the maker's to change, so any text in it has to be fine, and only the lines that
// are about something are ever put in or taken out: the rest stays as it is, to the byte.

type Words = { headline: string; body: string }
/** `was` is what an agent wrote before the maker changed it. It's only for the project it came from. */
export type Changed = { day: string; words: Words; was?: Words; project: { id: string; name: string } }
type Said = { text: string; at: number }
type Found = { words: Words; was?: Words; project?: string; at: number[] }

const SAID = '# What you told your agent, one line for each thing'
const CHANGED = '# Drafts that you changed'
const EMPTY = `# How you want your vibesquad posts, for all your projects. Your coding agent reads this before it writes a draft.
# vibesquad never sends this file anywhere. You can change it, or delete it. A line that starts with # is only a note.

${SAID}

${CHANGED}
`

// The words of a draft always stand behind a `>`, so nothing in them can look like something the maker said.
const HEADING = /^A draft you changed, \d{4}-\d\d-\d\d:$/
const HEADING_WITH_BEFORE = /^A draft you changed, \d{4}-\d\d-\d\d, in .* \(([0-9a-f]{8})\)\. Before:$/
const AFTER = 'After:'

/** Projects can have the same name, so they are known by the start of their id. */
export const shortId = (id: string) => id.slice(0, 8)
/** A line as the agent gets it. */
export const plain = (line: string) => tidy(line.trim().replace(/^[-*•]\s+/, ''), Infinity)
const linesOf = (text: string) => text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? []
const wordsOf = ([headline = '', ...body]: string[]): Words => ({ headline: headline.trim(), body: body.join('\n').trim() })

/** Null when there is no file. Throws when there is something that isn't text. */
export function readVoiceFile(): string | null {
  const path = places.voice()
  const kind = kindOf(path)
  if (kind === 'nothing') return null
  if (kind !== 'file') throw new Error('voice.txt is not a file')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path))
}

/** Everything that isn't a draft, a heading of ours or a note with a `#` is something the maker said. The newest come last. */
export function parse(text: string): { said: Said[]; changed: Found[] } {
  const said: Said[] = []
  const found: { words: string[]; was?: string[]; project?: string; at: number[] }[] = []
  let into: string[] | undefined
  for (const [at, whole] of linesOf(text).entries()) {
    const line = whole.trim()
    const [, project] = HEADING_WITH_BEFORE.exec(line) ?? []
    if (whole.startsWith('>')) {
      if (!into) continue
      into.push(whole.slice(1).replace(/^ /, '').replace(/[\r\n]+$/, ''))
      found.at(-1)!.at.push(at)
    } else if (project || HEADING.test(line)) {
      const one = { words: [], ...(project && { was: [], project }), at: [at] }
      found.push(one)
      into = one.was ?? one.words
    } else if (line === AFTER) {
      into = found.at(-1)?.words
      found.at(-1)?.at.push(at)
    } else if (!line) {
      // The empty line that is put after each one goes with it.
      if (found.at(-1)?.at.at(-1) === at - 1) found.at(-1)!.at.push(at)
    } else if (!line.startsWith('#')) {
      into = undefined
      if (plain(line)) said.push({ text: plain(line), at })
    }
  }
  const changed = found.map(({ words, was, project, at }) => ({ words: wordsOf(words), ...(was?.length && { was: wordsOf(was) }), project, at }))
  return { said, changed: changed.filter(({ words }) => words.headline) }
}

const newLine = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n')
const ended = (text: string) => (!text || /[\r\n]$/.test(text) ? text : text + newLine(text))
const orEmpty = (text: string | null) => (text?.trim() ? text : EMPTY)

export const without = (text: string, { at }: { at: number | number[] }) => {
  const gone = [at].flat()
  return linesOf(text).filter((_, line) => !gone.includes(line)).join('')
}

/** Puts it under the last one that is there, or under its heading. */
export function withSaid(given: string | null, line: string): string {
  const text = ended(orEmpty(given))
  const lines = linesOf(text)
  const at = parse(text).said.at(-1)?.at ?? lines.findIndex((one) => one.trim() === SAID)
  lines.splice(at < 0 ? lines.length : at + 1, 0, `- ${line}${newLine(text)}`)
  return lines.join('')
}

const quoted = ({ headline, body }: Words) =>
  [headline.replace(/\s+/g, ' ').trim(), ...(body ? body.split(/\r\n?|\n/) : [])].map((line) => `> ${line}`.trimEnd())
/** True for words that are the same once they are in the file. */
export const isSame = (a: Words, b: Words) => quoted(a).join('\n') === quoted(b).join('\n')

export function withChanged(given: string | null, { day, words, was, project }: Changed): string {
  const text = ended(orEmpty(given))
  const lines = was
    ? [`A draft you changed, ${day}, in ${tidy(project.name, 60)} (${shortId(project.id)}). Before:`, ...quoted(was), AFTER, ...quoted(words)]
    : [`A draft you changed, ${day}:`, ...quoted(words)]
  return text + [...lines, '', ''].join(newLine(text))
}

const LINE_MAX = 200
const ALL_MAX = 1500
const FILE_MAX = 1_000_000

/** What the maker said, for the hook's request: the newest lines that fit. `more` when some don't. Nothing for a broken file. */
export function saidInShort(): { lines: string[]; more: boolean } {
  try {
    // The hook runs after every turn, so it doesn't read through a file that is this big.
    if ((statSync(places.voice(), { throwIfNoEntry: false })?.size ?? 0) > FILE_MAX) return { lines: [], more: true }
    const said = parse(readVoiceFile() ?? '').said.map(({ text }) => withoutKeys(text))
    const lines: string[] = []
    let room = ALL_MAX
    for (const line of said.toReversed()) {
      if (line.length > LINE_MAX || line.length > room) continue
      lines.unshift(line)
      room -= line.length
    }
    return { lines, more: lines.length < said.length }
  } catch {
    return { lines: [], more: false }
  }
}
