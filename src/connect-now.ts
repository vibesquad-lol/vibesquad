import { setTimeout as sleep } from 'node:timers/promises'
import { agentsHere, type AgentId } from './agents.ts'
import { isConnected } from './api.ts'
import { openBrowser } from './browser.ts'
import { accountName, newLink } from './connect.ts'
import { ensureDesk } from './desk.ts'
import type { Talk } from './install.ts'
import { places, show, siteAddress } from './places.ts'

// Connecting this computer to the maker's account without a draft: at setup, or later with `vibesquad connect`.

export type ConnectReply = {
  /** `link`: nobody here can press Connect now, so the link is for someone to pass on or open. */
  state: 'already' | 'connected' | 'skipped' | 'late' | 'declined' | 'link'
  link?: string
  next: string
}

const WAIT = 10 * 60_000
/** How long `connect --wait` waits: under Claude Code's longest wait for a command (10 minutes), so the agent hears why it ended. */
export const AGENT_WAIT = 9.5 * 60_000

/** Which account this computer posts to, on which site. */
export function aboutAccount(): string {
  if (!isConnected()) return 'Not connected to an account yet. Your first post connects this computer.'
  const [host, name] = [new URL(siteAddress()).host, accountName()]
  return name ? `Connected to ${name} on ${host}.` : `This computer is connected to your account on ${host}.`
}

const isIn = () => agentsHere().filter(({ plugin }) => plugin === 'on' || plugin === 'off').map(({ agent }) => agent.id)
const makeLink = async (agents: AgentId[]) =>
  newLink(undefined, (await ensureDesk()).port, agents.map((id) => (id === 'claude' ? 'claude_code' : id)))

/**
 * Asks a person at a terminal, opens the Connect page and waits for it. Anyone who can't be asked gets the link. What it says
 * while it waits it says itself. `next` is the line about the account for the end. `agents` are the ones vibesquad is in, when
 * the caller knows.
 */
export async function connectNow({ say, ask, wait, isPerson }: Talk, agents?: AgentId[]): Promise<ConnectReply> {
  if (isConnected()) return { state: 'already', next: aboutAccount() }
  if (!ask) {
    const link = await makeLink(agents ?? isIn())
    const next = isPerson ? `Open this link to connect: ${link}`
      : `Give the maker this link to connect this computer to their vibesquad account: ${link}\n` +
        `Then run ${show(places.launcher())} connect --wait (allow it up to 10 minutes). It ends as soon as they press Connect. ` +
        `If it’s cut off, run ${show(places.launcher())} status to check.`
    return { state: 'link', link, next }
  }
  say('')
  const yes = await ask('Connect this computer to your vibesquad account?', true)
  // A stop is a no here: what came before it is done. It leaves the line with the question open.
  if (yes === null) say('')
  if (!yes) return { state: 'declined', next: aboutAccount() }
  const link = await makeLink(agents ?? isIn())
  if (!(await openBrowser(link))) say(`Open this link to connect: ${link}`)
  say('Waiting for you to press Connect in your browser. Ctrl+C skips this, and your first post will ask again.')
  const how = wait ? await wait(isConnected, WAIT) : 'late'
  if (how === 'skipped') return { state: 'skipped', link, next: aboutAccount() }
  if (how === 'late') {
    const next = `Still not connected. Your first post will ask again, or run: ${show(places.launcher())} connect`
    say(next)
    return { state: 'late', link, next }
  }
  // The key is saved a moment before whose it is.
  for (let tries = 0; tries < 20 && !accountName(); tries++) await sleep(100)
  const next = aboutAccount()
  say(next)
  return { state: 'connected', link, next }
}

/** What an agent hears once this computer is connected: tell the maker, and offer them a project. */
const connectedForAgent = () =>
  `${aboutAccount()} Tell the maker this computer is connected, and offer to set up this folder as a vibesquad project (setup_project).`

/**
 * `vibesquad connect --wait`, for an agent that gave the maker the link: waits up to 9½ minutes, asking nobody and opening
 * nothing, and ends as soon as this computer is connected. `late` when nobody pressed Connect.
 */
export async function waitForConnect(): Promise<ConnectReply> {
  if (isConnected()) return { state: 'already', next: connectedForAgent() }
  const until = Date.now() + AGENT_WAIT
  while (!isConnected()) {
    if (Date.now() > until) {
      return { state: 'late', next: `Still not connected after 9½ minutes. To check later, run: ${show(places.launcher())} status` }
    }
    await sleep(500)
  }
  // The key is saved a moment before whose it is.
  for (let tries = 0; tries < 20 && !accountName(); tries++) await sleep(100)
  return { state: 'connected', next: connectedForAgent() }
}
