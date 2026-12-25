import { join } from 'node:path'
import { isConnected } from './api.ts'
import { AGENTS, agentsHere, together, whereItIs, type AgentId, type AgentPlugin, type PluginState } from './agents.ts'
import { accountName } from './connect.ts'
import { installedVersion, kindOf } from './folder.ts'
import { howToRemove, type Talk } from './install.ts'
import { describeDrafts, draftsOf, type Drafts } from './permissions.ts'
import { GET_IT, here, isNewer, places, Problem, show, UPDATE_IT, versionIn } from './places.ts'
import { newerVersion } from './update.ts'

const inPlugin = [
  '.claude-plugin/plugin.json', '.mcp.json', 'hooks/hooks.json', 'plugin.json', 'mcp_config.json', 'hooks.json', 'skills/vibesquad-post/SKILL.md',
  'skills/vibesquad-scan/SKILL.md',
]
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
  ok: boolean; version: string; agents: { id: AgentId; plugin: PluginState }[]; drafts: Drafts; connected: boolean; connectedTo: string | null
  next: string
  /** The version that is out, when it's newer than this one. */
  newer: string | null
}

/** What to do about the plugin in an agent, when it isn't on. */
const PUT_RIGHT: Record<Exclude<PluginState, 'on'>, (agent: AgentPlugin) => string> = {
  off: ({ name, turnOn }) => `It's turned off in ${name}. To turn it on: ${turnOn}`,
  missing: ({ name }) => `It isn't in ${name}. To put it back, run: ${GET_IT}`,
  imported: ({ name }) => `${name} has an old copy of it. To put vibesquad's own back, run: ${GET_IT}`,
  unknown: ({ name }) => `${name} didn't answer, so this can't tell if the plugin is there.`,
}

export function status({ say }: Pick<Talk, 'say'>): StatusReply {
  const version = installedVersion()
  if (!version) throw new Problem(`vibesquad isn't set up on this computer. To set it up, run: ${GET_IT}`)
  const found = agentsHere()
  // When no agent answers, none of them can say if the plugin is there.
  const listed = found.length ? whereItIs(found) : AGENTS.map((agent) => ({ agent, plugin: 'unknown' as const }))
  const isWhole = !missingFrom(places.current()).length
  const connected = isConnected()
  const on = listed.filter(({ plugin }) => plugin === 'on').map(({ agent }) => agent)
  const next = !isWhole ? `A part of it is missing. To put it back, run: ${GET_IT}`
    : listed.flatMap(({ agent, plugin }) => (plugin === 'on' ? [] : [PUT_RIGHT[plugin](agent)])).join('\n')
  say([isWhole && on.length ? `vibesquad ${version} is in ${together(on)}.` : `vibesquad ${version} is on this computer.`, next].filter(Boolean).join('\n'))
  const newer = newerVersion()
  if (newer) say(`Version ${newer} is out. To update, run: ${UPDATE_IT}`)
  const connectedTo = accountName()
  if (connected) say(connectedTo ? `Connected to ${connectedTo}.` : 'This computer is connected to your account.')
  else say(`Not connected to an account. To connect it, run: ${show(places.launcher())} connect`)
  const drafts = describeDrafts(listed.map(({ agent }) => agent.id))
  for (const { line } of drafts) say(line)
  const mine = versionIn(here())
  if (mine && isNewer(mine, version)) say(`This copy is version ${mine}. To use it, run: ${GET_IT}`)
  say(howToRemove())
  const agents = listed.map(({ agent, plugin }) => ({ id: agent.id, plugin }))
  return { ok: isWhole && on.length === listed.length, version, agents, drafts: draftsOf(drafts), connected, connectedTo, next, newer }
}
