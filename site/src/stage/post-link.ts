import { tidyLink } from '@vibesquad/core'

export { tidyLink }

/** The link that goes to the site: none while what is typed isn't an address. */
export const savedLink = (text: string) => tidyLink(text) ?? ''

/** A kept link as the field shows it: without `https://`, except the rare one that would then mean another address. */
export function typedLink(link: string | null | undefined): string {
  const short = (link ?? '').replace(/^https:\/\//, '')
  return tidyLink(short) === link ? short : link ?? ''
}

const stores: Readonly<Record<string, string>> = { 'apps.apple.com': 'App Store', 'play.google.com': 'Google Play' }

/** Where a link goes, as people read it: the site's name, and the rest of the address apart. Undefined for no link. */
export function linkName(link: string | null | undefined): { name: string; rest: string } | undefined {
  const parts = link && tidyLink(link) && /^https:\/\/([^/?#]+)(.*)$/.exec(link)
  if (!parts) return
  const [, host, rest] = parts
  return Object.hasOwn(stores, host) ? { name: stores[host], rest: '' }
    : { name: host.replace(/^www\.(?=.*\.)/, ''), rest }
}

export const sameLink = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && !!tidyLink(a) && tidyLink(a) === tidyLink(b)

// The site's name has only letters (with their marks), digits, "." and "-", then maybe a port: "’s", a dash or an emoji
// right behind it is the sentence's. After it, all but blanks, quotes, marks that turn the direction of letters around,
// and the punctuation of languages that put no blank after it.
const address = /(?:https?:\/\/|www\.)[\p{L}\p{M}\p{N}]+(?:[.-]+[\p{L}\p{M}\p{N}]+)*(?::\d+)?(?:[/?#][^\s\p{Cc}\\<>"`“”«»…。、，！？；：（）「」『』【】《》\u200e\u200f\u202a-\u202e\u2066-\u2069]*)?/giu
// Behind a match: only a part of the address is here (cut at "…"), or the name goes on with what no link's name has, so
// the match would open another site.
const goesOn = /^(?:…|[_\u200c\u200d]+[\p{L}\p{N}]|[^\s/?#]*@)/u
const pairs: Readonly<Record<string, string>> = { ')': '(', ']': '[', '}': '{' }

/** Where an address that was found in a text ends: before the sentence's own punctuation, and a bracket opened outside. */
function withoutEnd(text: string): string {
  let end = text.length
  for (; end > 0; end--) {
    const last = text[end - 1]
    const before = text.slice(0, end)
    if (last in pairs ? before.split(last).length <= before.split(pairs[last]).length : !/[.,:;!?'’*_~|]/.test(last)) break
  }
  return text.slice(0, end)
}

/** The web addresses in a text that may be links: where each is, as it is shown, and where it goes. */
export function findAddresses(text: string): { from: number; to: number; shown: string; href: string }[] {
  const found: ReturnType<typeof findAddresses> = []
  for (const { 0: match, index } of text.matchAll(address)) {
    if (/[a-z0-9_@/.]/i.test(text[index - 1] ?? '') || goesOn.test(text.slice(index + match.length))) continue
    const typed = withoutEnd(match)
    const link = tidyLink(typed)
    if (!link) continue
    const [, scheme, host, rest] = /^(https?:\/\/)?([^/?#]*)(.*)$/i.exec(typed)!
    // The browser opens other letters as xn--…, and so does this show them.
    const real = /^[\x20-\x7e]*$/.test(host) ? host : /^https:\/\/([^/?#]*)/.exec(link)![1]
    found.push({ from: index, to: index + typed.length, shown: (scheme ?? '') + real + rest, href: /^http:/i.test(typed) ? 'http' + link.slice(5) : link })
  }
  return found
}

/** A text in pieces: its words, and the web addresses in it. */
export function addressesIn(text: string): (string | { shown: string; href: string })[] {
  const parts: (string | { shown: string; href: string })[] = []
  let done = 0
  for (const { from, to, shown, href } of findAddresses(text)) {
    if (from > done) parts.push(text.slice(done, from))
    parts.push({ shown, href })
    done = to
  }
  if (done < text.length) parts.push(text.slice(done))
  return parts
}
