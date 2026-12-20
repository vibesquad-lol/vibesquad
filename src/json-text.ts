// Changes one list in a JSON text and leaves every other character as it is. Reading it and writing it again would lose
// the order of some names, how numbers were written, and the maker's own lines. The text has to be valid JSON already.

type Item = { start: number; end: number; name?: string; value: number }
type Inside = { open: number; close: number; items: Item[] }

const after = (text: string, at: number, shape: RegExp): number => {
  shape.lastIndex = at
  return at + shape.exec(text)![0].length
}
const pastSpace = (text: string, at: number) => after(text, at, /\s*/y)
const pastWord = (text: string, at: number) => after(text, at, text[at] === '"' ? /"(?:[^"\\]+|\\.)*"/y : /[^\s,\]}]+/y)

/** Where the things in the list or object that opens at `open` start and end. */
function inside(text: string, open: number): Inside {
  const isObject = text[open] === '{'
  const items: Item[] = []
  let at = pastSpace(text, open + 1)
  while (text[at] !== (isObject ? '}' : ']')) {
    const start = at
    let name: string | undefined
    if (isObject) {
      at = pastWord(text, at)
      name = JSON.parse(text.slice(start, at))
      at = pastSpace(text, pastSpace(text, at) + 1)
    }
    const value = at
    at = '{['.includes(text[at]) ? inside(text, at).close + 1 : pastWord(text, at)
    items.push({ start, end: at, name, value })
    at = pastSpace(text, at)
    if (text[at] === ',') at = pastSpace(text, at + 1)
  }
  return { open, close: at, items }
}

/** The last one with this name is the one that counts. */
const named = ({ items }: Inside, name: string) => items.findLast((item) => item.name === name)

/** How this text is written: what starts a new line, and how far one step in is. Null when all of it is on one line. */
function layoutOf(text: string, { open, items }: Inside): { line: string; step: string } | null {
  const [, line, step] = (items[0] && /(\r?\n)([ \t]*)$/.exec(text.slice(open + 1, items[0].start))) ?? []
  if (line) return { line, step }
  return items.length ? null : { line: text.includes('\r\n') ? '\r\n' : '\n', step: '  ' }
}

/** Puts `added` at the end of the list or object, as the last thing in it is written. */
function append(text: string, { open, close, items }: Inside, added: string[], depth: number, layout: ReturnType<typeof layoutOf>): string {
  const last = items.at(-1)
  if (last) {
    const gap = /(\r?\n)?[ \t]*$/.exec(text.slice(open + 1, last.start))![0]
    return text.slice(0, last.end) + added.map((one) => `,${gap}${one}`).join('') + text.slice(last.end)
  }
  const lines = (steps: number) => (layout ? layout.line + layout.step.repeat(steps) : '')
  return text.slice(0, open + 1) + added.map((one) => lines(depth + 1) + one).join(',') + lines(depth) + text.slice(close)
}

function without(text: string, { open, close, items }: Inside, item: Item): string {
  const at = items.indexOf(item)
  if (items.length === 1) return text.slice(0, open + 1) + text.slice(close)
  return at ? text.slice(0, items[at - 1].end) + text.slice(item.end) : text.slice(0, item.start) + text.slice(items[1].start)
}

const top = (text: string) => inside(text, pastSpace(text, 0))

/** Adds words to the list under `names`, and makes what isn't there yet on the way to it. `made` is how many of them that was. */
export function addToList(text: string, names: string[], words: string[]): { text: string; made: number } {
  let here = top(text)
  const layout = layoutOf(text, here)
  for (const [depth, name] of names.entries()) {
    const item = named(here, name)
    if (item) {
      here = inside(text, item.value)
      continue
    }
    const value = names.slice(depth + 1).reduceRight<unknown>((inner, name) => ({ [name]: inner }), words)
    const written = layout ? JSON.stringify(value, null, layout.step).replaceAll('\n', layout.line + layout.step.repeat(depth + 1)) : JSON.stringify(value)
    return { text: append(text, here, [`${JSON.stringify(name)}:${layout ? ' ' : ''}${written}`], depth, layout), made: names.length - depth }
  }
  return { text: append(text, here, words.map((word) => JSON.stringify(word)), names.length, layout), made: 0 }
}

/** Takes the last of each of these words out of the list under `names`. Of the list and what it is in, the inner `made` go too when they are empty then. */
export function takeFromList(text: string, names: string[], words: string[], made: number): string {
  const find = (depth: number): Inside | undefined => {
    let here: Inside | undefined = top(text)
    for (const name of names.slice(0, depth)) {
      const item: Item | undefined = here && named(here, name)
      here = item && '{['.includes(text[item.value]) ? inside(text, item.value) : undefined
    }
    return here
  }
  for (const word of words) {
    const list = find(names.length)
    const item = list?.items.findLast(({ start, end }) => text[start] === '"' && JSON.parse(text.slice(start, end)) === word)
    if (list && item) text = without(text, list, item)
  }
  for (let depth = names.length; depth > names.length - made; depth--) {
    const here = find(depth)
    if (!here) continue
    if (here.items.length) break
    const around = find(depth - 1)!
    text = without(text, around, named(around, names[depth - 1])!)
  }
  return text
}
