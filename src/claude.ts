import { realpathSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AgentPlugin } from './agents.ts'
import { kindOf } from './folder.ts'
import { log } from './log.ts'
import { homeFolder, places, Problem, show } from './places.ts'
import { run } from './run.ts'

const MARKETPLACE = 'vibesquad'
export const PLUGIN = 'vibesquad@vibesquad'

type Entry = Record<string, unknown>

/** Some terminals put a stand-in named claude on the path, so finding one isn't enough. */
export function claudeWorks(): boolean {
  const { ok, stdout } = run('claude', ['--version'])
  return ok && /\d+\.\d+/.test(stdout)
}

const claude = (...args: string[]) => run('claude', ['plugin', ...args], { timeout: 120_000 })

/** One of Claude Code's lists, or null when this version of it can't give one. */
function list(...args: string[]): Entry[] | null {
  const { ok, stdout } = claude(...args, '--json')
  if (!ok) return null
  try {
    const entries: unknown = JSON.parse(stdout)
    return Array.isArray(entries) ? entries.filter((entry) => entry && typeof entry === 'object') : null
  } catch {
    return null
  }
}

function realpathOr(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

const isInHomeFolder = (path: unknown) =>
  typeof path === 'string' && [homeFolder(), realpathOr(homeFolder())].some((home) => path.startsWith(`${home}/`))

type Found = { marketplace?: Entry; plugin?: Entry; someoneElses: boolean }

/** What Claude Code has under our names, or null when it can't say. */
function find(): Found | null {
  const marketplaces = list('marketplace', 'list')
  const plugins = marketplaces && list('list')
  if (!plugins) return null
  const marketplace = marketplaces.find(({ name }) => name === MARKETPLACE)
  // Someone can also have the plugin for one project only, and that one is theirs.
  const plugin = plugins.find(({ id, scope }) => id === PLUGIN && (scope === undefined || scope === 'user'))
  // Anyone can give a marketplace this name. Ours is always a folder in the home folder.
  if (marketplace && !isInHomeFolder(marketplace.path ?? marketplace.installLocation)) return { someoneElses: true }
  if (!marketplace && plugin?.readFromFolder !== undefined && !isInHomeFolder(plugin.readFromFolder)) return { someoneElses: true }
  return { marketplace, plugin, someoneElses: false }
}

/** Claude Code's plugin can't be a copy that agy made, so it is never `imported`. */
export type PluginState = 'on' | 'off' | 'missing' | 'unknown'
export function pluginState(): PluginState {
  const found = find()
  if (!found) return 'unknown'
  if (!found.plugin) return 'missing'
  return found.plugin.enabled === false ? 'off' : 'on'
}

/** True when something of ours is in Claude Code, and when it can't say. */
export function isInClaude(): boolean {
  const found = find()
  return !found || Boolean(found.plugin ?? found.marketplace)
}

/** Stops when the plugin can't be added without changing something that isn't vibesquad's. */
export function checkPluginList(): Found {
  const found = find()
  if (!found) {
    throw new Problem("Claude Code couldn't show its plugins. Update it with `claude update`, then run this again.", ['A newer Claude Code'])
  }
  if (found.someoneElses) {
    throw new Problem(
      `Claude Code already has a plugin marketplace named ${MARKETPLACE} that isn't this one. If you don't need it, run this and ` +
        `then try again: claude plugin marketplace remove ${MARKETPLACE}`,
    )
  }
  return found
}

const samePlace = (one: string, other: string) => realpathOr(one) === realpathOr(other)

function change(...args: string[]): void {
  const { ok, output } = claude(...args)
  if (ok) return
  throw new Problem(
    "vibesquad couldn't add itself to Claude Code. Update Claude Code with `claude update`, then run this again.",
    ['A newer Claude Code'], `claude plugin ${args.join(' ')}: ${output}`,
  )
}

/** Puts our plugin into Claude Code, or updates it. Someone who turned it off keeps it off. */
export function addPlugin(version: string): { changed: boolean; off: boolean } {
  const folder = join(places.current(), 'plugin')
  let { marketplace, plugin } = checkPluginList()
  const off = plugin?.enabled === false
  const from = marketplace?.path ?? marketplace?.installLocation
  if (typeof from === 'string' && !samePlace(from, folder)) {
    // Removing it also removes the plugin.
    change('marketplace', 'remove', MARKETPLACE)
    marketplace = plugin = undefined
  }
  if (marketplace && plugin?.version === version) return { changed: false, off }
  if (marketplace) change('marketplace', 'update', MARKETPLACE)
  else change('marketplace', 'add', folder)
  if (!plugin) change('install', PLUGIN)
  else if (plugin.version !== version) change('update', PLUGIN)
  return { changed: true, off: off && plugin !== undefined }
}

/** Takes our plugin out of Claude Code. Returns a line for each thing that is still there afterwards. */
export function removePlugin(): string[] {
  const byHand = (found: Pick<Found, 'marketplace' | 'plugin'>) => [
    ...(found.plugin ? [`The plugin in Claude Code. To remove it, run: claude plugin uninstall ${PLUGIN}`] : []),
    ...(found.marketplace ? [`Its entry in Claude Code's plugin marketplaces. To remove it, run: claude plugin marketplace remove ${MARKETPLACE}`] : []),
  ]
  const before = claudeWorks() ? find() : null
  if (!before) {
    return [`The plugin in Claude Code, because Claude Code didn't answer. To remove it, run: claude plugin marketplace remove ${MARKETPLACE}`]
  }
  if (!before.plugin && !before.marketplace) return []
  const remove = (...args: string[]) => {
    const { ok, output } = claude(...args)
    if (!ok) log('uninstall', `claude plugin ${args.join(' ')}: ${output}`)
    return ok
  }
  const copies = !before.plugin || remove('uninstall', PLUGIN) ? removeCopies() : []
  if (before.marketplace) remove('marketplace', 'remove', MARKETPLACE)
  // It can say that it did something and not have done it.
  return [...byHand(find() ?? before), ...copies]
}

const copiesFolder = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'plugins', 'cache', MARKETPLACE)

/** True when Claude Code keeps a copy of our plugin. Only looks, so it also works when its command doesn't answer. */
export const hasOurCopy = () => kindOf(copiesFolder()) !== 'nothing'

/** Claude Code keeps its copies of a plugin for a while after it is gone. */
function removeCopies(): string[] {
  const copies = copiesFolder()
  try {
    if (kindOf(copies) === 'folder') rmSync(copies, { recursive: true, force: true })
  } catch (error) {
    log('uninstall', (error as Error).message)
  }
  return kindOf(copies) === 'nothing' ? [] : [`Claude Code's copy of the plugin, in ${show(copies)}. Nothing uses it any more.`]
}

export const claudeCode: AgentPlugin = {
  id: 'claude',
  name: 'Claude Code',
  works: claudeWorks,
  state: pluginState,
  check: () => void checkPluginList(),
  add: addPlugin,
  remove: removePlugin,
  turnOn: `claude plugin enable ${PLUGIN}`,
  reload: 'If Claude Code is open, type /reload-plugins in it.',
}
