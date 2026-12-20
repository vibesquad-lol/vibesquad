import { findKeys } from '@vibesquad/core'

/** Where the first key, token or password is: its line, and its first and last character in that line, all counted from 1. */
export function findSecret(text: string): { line: number; from: number; to: number } | null {
  const [found] = findKeys(text)
  if (!found) return null
  const before = text.slice(0, found.start).split('\n')
  const column = before.at(-1)!.length
  const length = text.slice(found.start, found.end).split('\n')[0].length
  return { line: before.length, from: column + 1, to: column + length }
}
