import type { PrivateThing } from './private-things.ts'

// What the helper on a computer and the `computer` function on VibeSquad's server say to each other.

/** The agents a computer can connect. The server keeps the same ids. */
export const AGENTS = { claude_code: 'Claude Code', antigravity: 'Antigravity' } as const
export type Agent = keyof typeof AGENTS
/** Each agent's creature, drawn in code like the crew, in site/assets/crew/<creature>.webp. */
export const CREATURES = { claude_code: 'crab', antigravity: 'apple' } as const satisfies Record<Agent, string>

/**
 * The agent a post or draft names, its creature, and how a byline says it: "the apple (Antigravity)". A post from before
 * posts named their agent was Claude Code's.
 */
export function agentOf(agent?: string | null) {
  const id: Agent = agent && Object.hasOwn(AGENTS, agent) ? agent as Agent : 'claude_code'
  return { id, creature: CREATURES[id], name: AGENTS[id], words: `the ${CREATURES[id]} (${AGENTS[id]})` }
}

/** What someone says to their agent to find projects worth a post, where the site and setup offer it. */
export const SCAN_PROMPT = 'Scan the folder I use for my coding projects for things to share and post on vibesquad.'

/** The database refuses a longer name. */
export const COMPUTER_NAME_MAX = 60
export const KEY_PREFIX = 'vsk_'

/** Paths after /functions/v1/computer. All but `connect` need `Authorization: Bearer <key>`. */
export const computerRoutes = {
  connect: '/connect',
  me: '/me',
  projects: '/projects',
  drafts: '/drafts',
  draft: (id: string) => `/drafts/${id}`,
  ready: (id: string) => `/drafts/${id}/ready`,
  startMedia: '/media/start',
  finishMedia: '/media/finish',
  finishFull: '/media/full',
  removeMedia: '/media/remove',
} as const

/** The verifier is 43 to 128 characters of A-Z a-z 0-9 - . _ ~, and its SHA-256 in base64url is the page's challenge. */
export type ConnectRequest = { code: string; verifier: string }
export type ConnectReply = { key: string; maker: { handle: string } }

export type MeReply = {
  handle: string
  projects: { id: string; name: string; slug: string; mode: 'off' | 'ask' | 'auto' }[]
}

export type ProjectRequest = { name: string; description?: string; link?: string | null; slug: string }
export type ProjectReply = { id: string; slug: string }

/** `draft` is an id the helper picked before it sent this. `day` is the date on the maker's computer, as 2026-12-20. */
export type SaveDraftRequest = {
  project: string
  day: string
  draft: string
  /** The version these words are based on, or null for a new draft. */
  baseVersion: number | null
  headline: string
  body: string
  /** The agent saving it. The server keeps the first one: who started a post never changes. */
  agent?: Agent
  /** The post's own link. Left out, the draft keeps the one it has, and an empty text takes it away. */
  link?: string
}
export type Marked = PrivateThing & { field: 'headline' | 'body' }
/** `link` is there only when the request had one, and not from a server that is older than links on drafts. */
export type SaveDraftReply = { id: string; version: number; url: string; marked: Marked[]; link?: string | null }

export type DraftReply = {
  status: 'draft' | 'posted'
  version: number
  headline: string
  body: string
  media: {
    id: string
    kind: 'picture' | 'animation' | 'video'
    width: number | null
    height: number | null
    alt: string
    state: 'uploading' | 'ready'
  }[]
  handEdited: boolean
  /** Not there from an older server. */
  link?: string | null
  /** True when the maker formatted the words, so they have marks in them. Not there from an older server. */
  formatted?: boolean
  audience: 'friends' | 'friends_of_friends' | 'public'
  url: string
}

export type ReadyRequest = { version: number }
export type ReadyReply = { url: string }

/** `mediaId` is an id the helper picked before it sent this. `seconds` is a video's length. */
export type StartMediaRequest = { draft: string; type: string; bytes: number; alt: string; mediaId: string; seconds?: number }
/** Without an `uploadUrl` the file is there from an earlier try, and only has to be finished. */
export type StartMediaReply = { mediaId: string; uploadUrl: string | null; version: number }
export type FinishMediaRequest = { mediaId: string; stage?: string; bar?: string; full?: true }
export type FinishFullRequest = { mediaId: string }
export type RemoveMediaRequest = { mediaId: string }
/**
 * `full` is there only when `finish` was asked for it and this picture can have a second, full-size file. Without an
 * `uploadUrl` that file is there from an earlier try, and only has to be finished.
 * `waiting`: a video isn't ready yet. Ask again in a second or so.
 */
export type MediaReply = { version: number; waiting?: true; full?: { uploadUrl: string | null } }
export type FinishFullReply = { full: true }

export type DisconnectReply = { disconnected: true }

/**
 * Any answer that isn't a 200. `address_taken` comes with `ideas`. `draft_changed` comes with the `id` of the draft
 * the day has, when there is one to read. `draft_gone` means the maker threw this draft away: its id is used up, and
 * new work starts a new draft with a new id. `try_later` is a failure on our side, and the same request can go again.
 */
export type ErrorReply = { error: string; ideas?: string[]; id?: string }
