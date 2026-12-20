import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE = /^(.*\/node_modules\/|node_modules\/)((?:@[^/]+\/)?[^/]+)\//
/** Where a package says which other one a part of it was copied from. */
const CARRIED = /^\/\/#region .*\/\.pnpm\/[^/]+\/node_modules\/((?:@[^/]+\/)?[^/]+)\//gm
const carriedVersion = (text: string, name: string) =>
  new RegExp(`/\\.pnpm/${name.replace('/', '\\+').replaceAll('.', '\\.')}@([\\d.]+)`).exec(text)?.[1] ?? ''

/**
 * The license texts of the packages that these files are from, and of the packages that those carry inside them, which have
 * their texts in licenses/. Stops the build when one is missing: whoever gets a copy of their code has to get it too.
 */
export function notices(files: string[]): string {
  const found = new Map<string, string>()
  const missing = new Set<string>()
  const add = (name: string, version: string, text: string | undefined) => {
    if (text) found.set(`${name} ${version}`, text.trim())
    else missing.add(`${name} ${version}`)
  }
  for (const file of files) {
    const [, before, name] = PACKAGE.exec(file) ?? []
    if (!name) continue
    const folder = join(before, name)
    const license = readdirSync(folder).find((one) => /^(licen[sc]e|copying)(\.\w+)?$/i.test(one))
    add(name, JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).version, license && readFileSync(join(folder, license), 'utf8'))
    const text = readFileSync(file, 'utf8')
    for (const carried of new Set([...text.matchAll(CARRIED)].map((match) => match[1]))) {
      const kept = fileURLToPath(new URL(`licenses/${carried.replace('/', '+')}.txt`, import.meta.url))
      add(carried, carriedVersion(text, carried), existsSync(kept) ? readFileSync(kept, 'utf8') : undefined)
    }
  }
  if (missing.size) throw new Error(`No license text for ${[...missing].join(', ')}. Put it in licenses/<name>.txt, beside licenses.ts.`)
  const parts = [...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, text]) => `${name}\n\n${text}`)
  return `VibeSquad's program has code from these packages in it. The pictures in assets/ are VibeSquad's own: see assets/NOTICE.\n\n${parts.join(`\n\n${'-'.repeat(80)}\n\n`)}\n`
}
