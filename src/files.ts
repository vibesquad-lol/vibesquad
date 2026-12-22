import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homeState, kindOf } from './folder.ts'
import { Problem, show } from './places.ts'
import { refusal } from './words.ts'

// For the helper's own files in ~/.vibesquad. Each is replaced in one step and only its owner can read it.

/** Null when the file isn't there, isn't a file of its own, or is damaged. */
export function readJson<T>(path: string): T | null {
  if (kindOf(path) !== 'file') return null
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'))
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

export const writeJson = (path: string, value: object) => writePrivate(path, JSON.stringify(value))

export function writePrivate(path: string, contents: string | Uint8Array): void {
  // Also so that a program that is still running can't bring the folder back after an uninstall.
  if (homeState() !== 'ours') throw refusal('not_set_up')
  if (!['nothing', 'file'].includes(kindOf(path))) {
    throw new Problem(`There is something at ${show(path)} that vibesquad didn't put there. Move it, then try again.`)
  }
  rmSync(`${path}.new`, { force: true })
  writeFileSync(`${path}.new`, contents, { mode: 0o600, flag: 'wx' })
  renameSync(`${path}.new`, path)
}
