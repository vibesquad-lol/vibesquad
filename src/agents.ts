import { antigravity } from './antigravity.ts'
import { claudeCode } from './claude.ts'

export type AgentId = 'claude' | 'antigravity'
/** `imported`: a copy that `agy plugin import claude` made, whose tools don't start in Antigravity. */
export type PluginState = 'on' | 'off' | 'missing' | 'imported' | 'unknown'

/** One agent that vibesquad can be added to. */
export type AgentPlugin = {
  id: AgentId
  name: 'Claude Code' | 'Antigravity'
  /** The agent's command answers --version with a version. */
  works(): boolean
  state(): PluginState
  /** Throws a Problem when adding the plugin would change something that isn't vibesquad's. */
  check(): void
  /** Puts our plugin in, or updates it. Someone who turned it off keeps it off. */
  add(version: string): { changed: boolean; off: boolean }
  /** Takes our plugin out. Returns a line for each thing that is still there afterwards. */
  remove(): string[]
  /** What a person types to turn the plugin back on. */
  turnOn: string
  /** What a person does for an agent that is open to load the plugin. */
  reload: string
}

export const AGENTS: AgentPlugin[] = [claudeCode, antigravity]

export const agent = (id: AgentId): AgentPlugin => AGENTS.find((one) => one.id === id)!

/** The agents' names, for a sentence: 'Claude Code', 'Antigravity' or 'Claude Code and Antigravity'. */
export const together = (agents: AgentPlugin[]): string => agents.map(({ name }) => name).join(' and ')

/** The agents that work on this computer, each with the state of our plugin in it. */
export const agentsHere = () => AGENTS.filter((one) => one.works()).map((one) => ({ agent: one, plugin: one.state() }))

/** The agents vibesquad is in. When it is in none of them, all of them, so each can say that it's missing. */
export function whereItIs(here: { agent: AgentPlugin; plugin: PluginState }[]) {
  const isIn = here.filter(({ plugin }) => plugin !== 'missing')
  return isIn.length ? isIn : here
}
