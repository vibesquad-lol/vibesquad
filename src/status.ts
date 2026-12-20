import { join } from 'node:path'
import { isConnected } from './api.ts'
import { pluginState, PLUGIN, type PluginState } from './claude.ts'
import { accountName } from './connect.ts'
import { installedVersion, kindOf } from './folder.ts'
import { howToRemove, type Talk } from './install.ts'
import { describeDrafts, type Drafts } from './permissions.ts'
import { GET_IT, here, isNewer, places, Problem, versionIn } from './places.ts'

const inPlugin = ['.claude-plugin/plugin.json', '.mcp.json', 'hooks/hooks.json', 'skills/vibesquad-post/SKILL.md']
/** What a copy can't do without, next to its program. */
const missingFrom = (folder: string) => ['package.json', 'launcher.sh', 'hook.mjs', ...inPlugin.map((name) => `plugin/plugins/vibesquad/${name}`)]
  .filter((name) => kindOf(join(folder, name)) !== 'file')

/** Checks that this copy can do its work: that all of it is here, and the part that prepares pictures loads. */
export async function checkSelf(): Promise<{ ok: true; version: string }> {
  const version = versionIn(here())
  const [missing] = missingFrom(here())
  if (!version || missing) throw new Error(`${missing ?? 'package.json'} is missing.`)
  await import('sharp')
  return { ok: true, version }
}

export type StatusReply = {
  ok: boolean; version: string; plugin: PluginState; drafts: Drafts; connected: boolean; connectedTo: string | null; next: string
}

export function status({ say }: Pick<Talk, 'say'>): StatusReply {
  const version = installedVersion()
  if (!version) throw new Problem(`VibeSquad isn't set up on this computer. To set it up, run: ${GET_IT}`)
  const plugin = pluginState()
  const isWhole = !missingFrom(places.current()).length
  const connected = isConnected()
  const next = !isWhole ? `A part of it is missing. To put it back, run: ${GET_IT}` : {
    on: '',
    off: `It's turned off in Claude Code. To turn it on: claude plugin enable ${PLUGIN}`,
    missing: `It isn't in Claude Code. To put it back, run: ${GET_IT}`,
    unknown: "Claude Code didn't answer, so this can't tell if the plugin is there.",
  }[plugin]
  say(next ? `VibeSquad ${version} is on this computer.\n${next}` : `VibeSquad ${version} is in Claude Code.`)
  const connectedTo = accountName()
  if (connected) say(connectedTo ? `Connected to ${connectedTo}.` : 'This computer is connected to your account.')
  const { drafts, line } = describeDrafts()
  say(line)
  const mine = versionIn(here())
  if (mine && isNewer(mine, version)) say(`This copy is version ${mine}. To use it, run: ${GET_IT}`)
  say(howToRemove())
  return { ok: plugin === 'on' && isWhole, version, plugin, drafts, connected, connectedTo, next }
}
