import { chmodSync, statSync, writeFileSync } from 'node:fs'
import { KEY_PREFIX } from '@vibesquad/core'
import { homeState, kindOf } from './folder.ts'
import { places } from './places.ts'

const LIMIT = 1024 * 1024
const KEYS = new RegExp(`${KEY_PREFIX}[\\w-]+`, 'g')
export const withoutKeys = (text: string) => text.replace(KEYS, `${KEY_PREFIX}…`)

/**
 * Notes what went wrong, for the person to read or send us. Never give it a draft's words or a file's contents. It never
 * makes the folder, so a program that is still running can't bring it back after an uninstall.
 */
export function log(command: string, whatHappened: string): void {
  try {
    if (homeState() !== 'ours' || !['nothing', 'file'].includes(kindOf(places.log()))) return
    const text = withoutKeys(whatHappened).trim().slice(-2000).replace(/\s*\n\s*/g, ' / ')
    const full = (statSync(places.log(), { throwIfNoEntry: false })?.size ?? 0) >= LIMIT
    writeFileSync(places.log(), `${new Date().toISOString()} ${command}: ${text}\n`, { flag: full ? 'w' : 'a', mode: 0o600 })
    chmodSync(places.log(), 0o600)
  } catch {
    // A full disk or a folder that can't be written to must not stop the work itself.
  }
}
