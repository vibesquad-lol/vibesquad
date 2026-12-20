export type PrivateThing = { kind: 'key' | 'email' | 'private address' | 'home folder'; start: number; end: number }

const keys = /(?<![\w-])(?:sk-(?:proj-)?[\w-]{20,}|(?:sk_live_|sk_test_|rk_live_|whsec_)[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{36}|vsk_[\w-]{43}|AKIA[A-Z0-9]{16}|sb_secret_[\w-]{16,}|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+)(?![\w-])|-----BEGIN (?:(?:RSA|EC|DSA|OPENSSH|ENCRYPTED) )?PRIVATE KEY-----/g
const otherKeys = [
  /(?<![\w-])(?:gh[ousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|glpat-[\w-]{16,}|xox[abeoprs]-[\w-]{10,}|AIza[\w-]{30,}|npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,}|ASIA[A-Z0-9]{16}|SG\.[\w-]{16,}\.[\w-]{16,})/g,
  /-----BEGIN PGP PRIVATE KEY BLOCK-----/g,
  /https:\/\/(?:hooks\.slack(?:-gov)?\.com\/(?:services|workflows|triggers)|(?:[a-z]{1,10}\.)?discord(?:app)?\.com\/api\/webhooks)\/[\w/-]{20,}/gi,
  // A password in an address, with or without a name before it.
  /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]{0,30}:\/\/[^\s/@:]{0,200}:[^\s/@]{1,500}@/gi,
  /(?<![\w-])bearer[ \t]{1,9}(?=[\w.~+/-]{0,500}\d)[\w.~+/-]{20,500}/gi,
]

// A name, then = or :, then its value. What the name and the value say is looked at below, so that each pattern stays
// simple: one that tries many ways to read the same text takes minutes on a long one. A value can have a name in it again.
const named = [
  /(?<!\w|\w[.-])((?:(?:api|access|secret|private) )?[a-z_][\w.-]{0,100})(["'`]?\]?[ \t]{0,9}(?:=>|:=|[:=](?!=))[ \t]{0,9}["'`]?)(?=([^\s"'`]{6,500}))/gi,
  /(?<![\w-])(--[a-z][\w-]{0,60})([ \t]{1,9}["'`]?)(?=([^\s"'`]{6,500}))/gi,
]
const passwordWord = /(?:password|passwd|passphrase|passcode|pwd)$/
const secretWord = /(?:secret|token|credentials?|(?:api|access|secret|private|auth)keys?)$/
/** KEY alone is a word like any other. After one of these it is a key. */
const beforeKey = /^(?:api|access|secret|private|signing|encryption|auth|service|role|master|admin|client|app|server|license|webhook|deploy|jwt|session|account|shared)$/
const aboutIt = /^(?:limit|count|length|size|max|min|url|uri|endpoint|host|name|file|path|type|expiry|expires|ttl|policy|field|label|hint|prefix|header)$/
/** A whole one, like $NAME, ${…}, %NAME%, <…>, {{…}}, […] or (…). Passwords can start with any of those signs. */
const placeholder = /^(?:\$[A-Z_][A-Z0-9_]*|\$?(?:\{\{[^{}\n]{1,100}\}\}|\([^()\n]{1,100}\))|\$\{[^{}\n]{1,100}\}|%\w{1,60}%|<[^<>\n]{1,100}>|\[[^[\]\n]{1,100}\])(?=[.,;:!?)\]}]*(?:[\s"'`]|$))/
const standsForOne = /^(?:https?:|process\.|import\.|your[-_]|x{4}|\*{3}|\.{3}|[a-z_][\w.]*\()|^[a-z_]+(?:\.[a-z_]+)+$/i

function isKey(name: string, between: string, value: string): boolean {
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean)
  if (standsForOne.test(value) || aboutIt.test(words.at(-1) ?? '')) return false
  const inCode = /[_-]|[a-z][A-Z]/.test(name)
  const isString = /["'`]$/.test(between)
  const looksMade = /\d|[^A-Za-z][A-Za-z]|[a-z][A-Z]/.test(value) || value.length >= 24
  if (words.some((word) => passwordWord.test(word)) || (inCode && words.includes('pass'))) {
    return looksMade || isString || (inCode && between.includes('='))
  }
  const isSecret = words.some((word, at) => secretWord.test(word) || (/^keys?$/.test(word) && beforeKey.test(words[at - 1] ?? '')))
  if (!isSecret || value.length < 8) return false
  // In a sentence, a secret can be a thing anyone may know.
  return inCode ? looksMade && !/^[a-z]+$/.test(value) || isString || between.includes('=') : /\d/.test(value) && !/^\d+(?:-[a-z]+)+$/i.test(value)
}

const emails = /(?<![\w.!#$%&'*+/=?^`{|}~@-])[\w!#$%&'*+/=?^`{|}~-](?:[\w.!#$%&'*+/=?^`{|}~-]{0,62}[\w!#$%&'*+/=?^`{|}~-])?@(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}(?![\w@-]|\.[\w-])/gi
const addresses = /\bhttps?:\/\/[^\s<>"'(){}`]+/gi
const homes = /(?<![\w./\\~:-])(?:\/(?:Users|home)\/[\w.-]+(?:\/[^\s<>"'(){}`]*)?|~\/[^\s<>"'(){}`]+|[a-zA-Z]:\\Users\\[\w.-]+(?:\\[^\s<>"'(){}`]*)?)/g

function privateAddress(address: string): boolean {
  let host: string
  try {
    host = new URL(address).hostname.toLowerCase().replace(/\.$/, '')
  } catch {
    return false
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.ts.net') || host.endsWith('.local')) return true
  if (host === '[::1]' || /^\[(?:f[cd]|fe[89ab])/i.test(host)) return true
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false
  const [a, b] = host.split('.').map(Number)
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
    || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)
}

function withoutTrailingPunctuation(value: string): string {
  let end = value.length
  while (end > 0 && '.,;!?'.includes(value[end - 1])) end--
  return value.slice(0, end)
}

/** Keys, tokens and passwords, also inside something else that is private. They can overlap. */
export function findKeys(text: string): PrivateThing[] {
  const found: PrivateThing[] = [keys, ...otherKeys].flatMap((shape) => [...text.matchAll(shape)].map((match) =>
    ({ kind: 'key', start: match.index, end: match.index + match[0].length })))
  for (const shape of named) {
    for (const { index, 1: name, 2: between, 3: rest } of text.matchAll(shape)) {
      const value = withoutTrailingPunctuation(rest)
      const at = index + name.length + between.length
      if (value.length >= 6 && !placeholder.test(text.slice(at, at + 200)) && isKey(name, between, value)) {
        found.push({ kind: 'key', start: index, end: at + value.length })
      }
    }
  }
  return found.sort((a, b) => a.start - b.start || b.end - a.end)
}

export function findPrivateThings(text: string): PrivateThing[] {
  const matches = findKeys(text)
  for (const match of text.matchAll(emails)) {
    if (!match[0].split('@')[0].includes('..')) {
      matches.push({ kind: 'email', start: match.index, end: match.index + match[0].length })
    }
  }
  for (const match of text.matchAll(addresses)) {
    const address = withoutTrailingPunctuation(match[0])
    if (privateAddress(address)) {
      matches.push({ kind: 'private address', start: match.index, end: match.index + address.length })
    }
  }
  for (const match of text.matchAll(homes)) {
    const path = withoutTrailingPunctuation(match[0])
    matches.push({ kind: 'home folder', start: match.index, end: match.index + path.length })
  }
  matches.sort((a, b) => a.start - b.start || b.end - a.end)
  const result: PrivateThing[] = []
  for (const match of matches) {
    if (match.start >= (result.at(-1)?.end ?? 0)) result.push(match)
  }
  return result
}
