import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { hostname } from 'node:os'
import type { IncomingMessage } from 'node:http'
import { type Agent, AGENTS, COMPUTER_NAME_MAX, tidy } from '@vibesquad/core'
import { isConnected } from './api.ts'
import { readJson, writeJson } from './files.ts'
import { holding } from './lock.ts'
import { apiAddress, places, siteAddress } from './places.ts'
import { refusal, type Word } from './words.ts'

// The Connect links that were opened. They are in a file, because the desk can stop and start again in between.

export const HOUR = 60 * 60_000

export type Link = {
  /** What the browser has to bring back, so nobody else can finish this. Only the browser that opened the link hears it. */
  state: string
  /** Proves to the server that it was this computer that asked. Gone once it has been used, or is too old to be. */
  verifier?: string
  /** The secret part of the link, and of the address that shows how it's going. */
  page: string
  /** What the cookie of the browser that opened it hashes to. */
  cookie?: string
  openedAt?: number
  at: number
  api: string
  /** None for a link made at setup: that one only connects. */
  project?: string
  /** `dropped`: the agent got a newer link for this project. `shared`: two browsers opened it, so neither can use it. */
  status: 'waiting' | 'working' | 'done' | 'failed' | 'dropped' | 'shared'
  why?: Word
  /** The path on our site to end at. */
  goTo?: string
  /** Which agent asked. The desk that opens the Connect page is another program, so it reads it from here. */
  agent?: Agent
  /** The agents whose creatures its pages show. A link from setup is nobody's in particular, so it has all that vibesquad is in. */
  agents?: Agent[]
}
type Saved = { links: Link[]; justConnected?: boolean; account?: { api: string; handle: string } }

const random = () => randomBytes(32).toString('base64url')
const hash = (text: string) => createHash('sha256').update(text).digest('base64url')
const read = (): Saved => {
  const saved = readJson<Saved>(places.connect())
  return { justConnected: saved?.justConnected === true, links: Array.isArray(saved?.links) ? saved.links : [], account: saved?.account }
}
const change = (work: (saved: Saved) => void) => holding(places.connectLock(), () => {
  const saved = read()
  work(saved)
  writeJson(places.connect(), saved)
})

export const isOld = ({ at }: Link) => Date.now() - at > HOUR

/**
 * The agent whose tools or commands are running. Antigravity's MCP config sets VIBESQUAD_AGENT, and its hooks have
 * ANTIGRAVITY_CONVERSATION_ID. A command it runs without either connects as Claude Code, which only changes the name shown.
 */
export function connectingAgent(): Agent {
  if (process.env.VIBESQUAD_AGENT === 'antigravity' || process.env.ANTIGRAVITY_CONVERSATION_ID) return 'antigravity'
  return 'claude_code'
}
export const links = () => read().links.filter(({ api }) => api === apiAddress())

/** A new link for the maker's browser, for this project's draft, or with no project only to connect. The one before it stops working. */
export async function newLink(project: string | undefined, port: number, agents: Agent[] = [connectingAgent()]): Promise<string> {
  const link: Link = {
    state: random(), verifier: random(), page: random(), at: Date.now(), api: apiAddress(), project, status: 'waiting', agent: connectingAgent(), agents,
  }
  await change((saved) => {
    for (const one of saved.links) if (one.project === project && ['waiting', 'shared'].includes(one.status)) one.status = 'dropped'
    // An old one is kept for a while, to be able to say that it's old.
    saved.links = [...saved.links.filter(({ at }) => Date.now() - at < 7 * 24 * HOUR).slice(-19), link]
    for (const one of saved.links) if (isOld(one) || one.status === 'dropped') delete one.verifier
  })
  return `http://127.0.0.1:${port}/c/${link.page}`
}

/** A link that an older helper saved doesn't always say, and then it's none. */
export const agentsOf = ({ agent, agents, project }: Link): Agent[] =>
  (Array.isArray(agents) ? agents : project && agent ? [agent] : []).filter((one) => Object.hasOwn(AGENTS, one))

/** Our site's Connect page for a link. */
export function connectPage({ verifier, state, agent }: Link, port: number): string {
  const asked = new URLSearchParams({
    challenge: hash(verifier!), state, port: String(port),
    name: tidy(hostname().replace(/\.local$/, ''), COMPUTER_NAME_MAX) || 'This computer',
    // A link saved by an older helper has none.
    agent: agent === 'antigravity' ? agent : 'claude_code',
  })
  return `${siteAddress()}/connect?${asked}`
}

const cookieName = ({ page }: Link) => `vibesquad_${hash(page).slice(0, 12)}`

/** Makes a link belong to the browser that gets this cookie. Nothing when another browser was first. */
export async function claim(link: Link): Promise<string | undefined> {
  const value = random()
  let isFirst = false
  await change(({ links }) => {
    const saved = links.find(({ page }) => page === link.page)
    if (!saved || saved.status !== 'waiting' || saved.cookie) return
    saved.cookie = hash(value)
    saved.openedAt = Date.now()
    isFirst = true
  })
  // Lax, because the browser comes back from our site, and that has another address.
  return isFirst ? `${cookieName(link)}=${value}; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax` : undefined
}

/** Nobody can tell which of two browsers is the maker's, and the other can be of someone else on this computer. */
export const dropShared = (link: Link) => change(({ links }) => {
  const saved = links.find(({ page }) => page === link.page)
  if (saved?.status !== 'waiting') return
  saved.status = 'shared'
  delete saved.verifier
  delete saved.cookie
})

/** Every program that listens on 127.0.0.1 gets the cookie too, so what it opens is only there for a moment. */
export const isJustOpened = ({ openedAt = 0 }: Link) => Date.now() - openedAt < 5 * 60_000

/** True for the browser that opened the link first. */
export function isTheirs({ headers }: IncomingMessage, link: Link): boolean {
  const name = `${cookieName(link)}=`
  const [value] = (headers.cookie ?? '').split(/; */).flatMap((one) => (one.startsWith(name) ? one.slice(name.length) : []))
  return value !== undefined && link.cookie !== undefined && timingSafeEqual(Buffer.from(hash(value)), Buffer.from(link.cookie))
}

export const updateLink = (state: string, values: Partial<Link>) => change(({ links }) => {
  const link = links.find((one) => one.state === state)
  if (link) Object.assign(link, values)
})

/** Only for a link that can still be used. */
export const startLink = (state: string) => change(({ links }) => {
  const link = links.find((one) => one.state === state)
  if (!link || link.status === 'dropped' || link.status === 'shared') throw refusal('code_old')
  Object.assign(link, { status: 'working', why: undefined })
})

export const noteConnected = (handle: string) => change((saved) => {
  saved.justConnected = true
  saved.account = { api: apiAddress(), handle }
})

/** Whose account this computer is connected to, like @maya. Null when it isn't, or when nobody said yet. */
export function accountName(): string | null {
  const { account } = read()
  return isConnected() && account?.api === apiAddress() && typeof account.handle === 'string' ? `@${account.handle}` : null
}

export async function rememberAccount(handle: string): Promise<void> {
  if (accountName() !== `@${handle}`) await change((saved) => { saved.account = { api: apiAddress(), handle } })
}

/** True once, for the first answer after this computer was connected. */
export async function wasJustConnected(): Promise<boolean> {
  if (!read().justConnected) return false
  await change((saved) => { saved.justConnected = false })
  return true
}
