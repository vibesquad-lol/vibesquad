import { readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AgentPlugin, PluginState } from './agents.ts'
import { kindOf } from './folder.ts'
import { log } from './log.ts'
import { places, Problem, show } from './places.ts'
import { run } from './run.ts'

const NAME = 'vibesquad'
const HOMEPAGE = 'https://vibesquad.lol'
const UNINSTALL = `agy plugin uninstall ${NAME}`

type Entry = Record<string, unknown>

/** Some terminals put a stand-in named agy on the path, so finding one isn't enough. */
function agyWorks(): boolean {
  const { ok, stdout } = run('agy', ['--version'])
  return ok && /\d+\.\d+/.test(stdout)
}

const agy = (...args: string[]) => run('agy', ['plugin', ...args], { timeout: 120_000 })

/** The plugin named vibesquad in Antigravity: undefined when there is none, null when agy can't say. */
function find(): Entry | undefined | null {
  const { ok, stdout } = agy('list', '--json')
  if (!ok) return null
  try {
    const entries: unknown = JSON.parse(stdout)
    if (!Array.isArray(entries)) return null
    return entries.find((entry) => entry && typeof entry === 'object' && entry.name === NAME)
  } catch {
    return null
  }
}

/** A copy that `agy plugin import claude` made from Claude Code's plugin. */
const isImported = (entry: Entry) => entry.source === 'claude-code'

/** Anyone can call a plugin vibesquad. Ours says where it comes from, in the file that agy reads for that kind of copy. */
function isOurs(entry: Entry): boolean {
  if (typeof entry.path !== 'string') return false
  try {
    const manifest = JSON.parse(readFileSync(join(entry.path, isImported(entry) ? '.claude-plugin/plugin.json' : 'plugin.json'), 'utf8'))
    return manifest?.homepage === HOMEPAGE
  } catch {
    return false
  }
}

/**
 * When agy can't list its plugins: whether ours is in the folder agy keeps them in. `unreadable` when a plugin of that name
 * is there and its manifest can't be read, so whose it is can't be told.
 */
function onDisk(): 'ours' | 'none' | 'unreadable' {
  const folder = join(homedir(), '.gemini/config/plugins', NAME)
  const manifests = ['plugin.json', '.claude-plugin/plugin.json'].map((file) => join(folder, file)).filter((path) => kindOf(path) === 'file')
  if (!manifests.length) return 'none'
  let read = false
  for (const path of manifests) {
    try {
      if (JSON.parse(readFileSync(path, 'utf8'))?.homepage === HOMEPAGE) return 'ours'
      read = true
    } catch {}
  }
  return read ? 'none' : 'unreadable'
}

const FROM_DISK = { ours: 'on', none: 'missing', unreadable: 'unknown' } as const

function state(): PluginState {
  const entry = find()
  if (entry === null) return FROM_DISK[onDisk()]
  if (!entry) return 'missing'
  if (isImported(entry)) return 'imported'
  return entry.enabled === false ? 'off' : 'on'
}

const cantAdd = (detail?: string) =>
  new Problem("vibesquad couldn't add itself to Antigravity. Update it with agy update, then run this again.", ['A newer Antigravity'], detail)

/** Our entry, or none. Stops when the plugin can't be added without changing something that isn't vibesquad's. */
function checked(): Entry | undefined {
  const entry = find()
  if (entry === null) throw cantAdd('agy plugin list --json gave no list')
  if (entry && !isOurs(entry)) {
    throw new Problem(`Antigravity already has a plugin named ${NAME} that isn't this one. If you don't need it, run this and then try again: ${UNINSTALL}`)
  }
  return entry
}

/** Puts our plugin into Antigravity, or updates it. agy keeps a plugin that was turned off turned off when it is installed again. */
function add(version: string): { changed: boolean; off: boolean } {
  const entry = checked()
  const off = entry?.enabled === false
  if (entry && !isImported(entry) && entry.version === version) return { changed: false, off }
  const folder = join(places.current(), 'plugin/plugins', NAME)
  const { ok, output } = agy('install', folder)
  if (!ok) throw cantAdd(`agy plugin install ${folder}: ${output}`)
  return { changed: true, off }
}

/** What agy keeps of a plugin outside its own folder, which `agy plugin uninstall` leaves behind: [folder, name in it]. */
const COPIES = [['plugin_data', NAME], ['mcp', `${NAME}_${NAME}`]]

/**
 * Deletes a copy when it is a real folder, or takes out a link in its place. When a folder on the way to it is a link, the
 * copy isn't in ~/.gemini, and nothing is deleted. True when it is gone.
 */
function removeCopy(path: string, onTheWay: string[]): boolean {
  if (onTheWay.every((folder) => kindOf(folder) === 'folder') && ['folder', 'link'].includes(kindOf(path))) {
    try {
      rmSync(path, { recursive: true, force: true })
    } catch (error) {
      log('uninstall', (error as Error).message)
    }
  }
  return kindOf(path) === 'nothing'
}

function removeCopies(): string[] {
  const gemini = join(homedir(), '.gemini')
  const cli = join(gemini, 'antigravity-cli')
  return COPIES.flatMap(([folder, name]) => {
    const path = join(cli, folder, name)
    return removeCopy(path, [gemini, cli, join(cli, folder)]) ? [] : [`Antigravity’s copy of vibesquad’s tools, in ${show(path)}. Nothing uses it any more.`]
  })
}

/** Takes our plugin out of Antigravity. Returns a line for each thing that is still there afterwards. */
function remove(): string[] {
  const before = agyWorks() ? find() : null
  // Someone else's plugin of this name is theirs, and so is what agy keeps for it. When agy can't say, only one of ours on
  // disk is taken out.
  if ((before && !isOurs(before)) || (before === null && onDisk() !== 'ours')) return []
  if (before) {
    const { ok, output } = agy('uninstall', NAME)
    if (!ok) log('uninstall', `${UNINSTALL}: ${output}`)
  }
  // It can say that it did something and not have done it.
  const left = before === null || (before !== undefined && find() !== undefined)
  return [
    ...(left ? [`The plugin in Antigravity. To remove it, run: ${UNINSTALL}`] : []),
    ...removeCopies(),
  ]
}

export const antigravity: AgentPlugin = {
  id: 'antigravity',
  name: 'Antigravity',
  works: agyWorks,
  state,
  check: () => void checked(),
  add,
  remove,
  turnOn: `agy plugin enable ${NAME}`,
  reload: 'If Antigravity is open, quit it and start it again.',
}
