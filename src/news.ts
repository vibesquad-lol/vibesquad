import { rmSync } from 'node:fs'
import type { Agent } from '@vibesquad/core'
import type { Draft } from './drafts.ts'
import { readJson, writeJson } from './files.ts'
import { kindOf } from './folder.ts'
import { holding } from './lock.ts'
import { places } from './places.ts'
import type { Project } from './projects.ts'

// What waits for an agent until the maker's next message, or until its next step. The hooks' own lines look for this file
// before they start anything, so it's only there while something waits. It never has words of a draft in it.

const DAY = 24 * 60 * 60_000
/** How long the turn that says a draft was posted can take. */
const TELLING = 2 * 60_000
const PATIENCE = 1500

export type What = 'posted' | 'deleted'
type DraftNews = { id: string; what: What; agent?: Agent; at: number }
/** `told` is when an agent was woken to say that a draft was posted, and `over` when Antigravity's wait for that had to end. */
type Waiting = { question?: number; draft?: DraftNews; told?: number; over?: number }
type Id = Pick<Project, 'id'>

function read(now: number): Record<string, Waiting> {
  const isFresh = (at: unknown, most = DAY) => typeof at === 'number' && at <= now && now - at < most
  const all: [string, Waiting][] = []
  for (const [id, waiting] of Object.entries(readJson<Record<string, Waiting | null>>(places.news()) ?? {})) {
    const { question, draft, told, over } = waiting ?? {}
    const isNews = isFresh(draft?.at) && ['posted', 'deleted'].includes(draft!.what)
    all.push([id, {
      ...(isFresh(question) && { question }), ...(isNews && { draft }), ...(isFresh(told, TELLING) && { told }), ...(isFresh(over) && { over }),
    }])
  }
  return Object.fromEntries(all.filter(([, waiting]) => Object.keys(waiting).length))
}

/** Changes what waits for one project, one program at a time. The file goes when nothing waits any more. */
const change = <T>({ id }: Id, now: number, work: (waiting: Waiting) => T): Promise<T> => holding(places.newsLock(), () => {
  const all = read(now)
  const waiting = all[id] ??= {}
  const result = work(waiting)
  if (!Object.values(waiting).some(Boolean)) delete all[id]
  if (Object.keys(all).length) writeJson(places.news(), all)
  else rmSync(places.news(), { force: true })
  return result
}, PATIENCE)

const isNothing = () => kindOf(places.news()) === 'nothing'

/** The question whether something is worth a post. */
export const leaveQuestion = (project: Id, now = Date.now()) => change(project, now, (waiting) => void (waiting.question = now))

export const leaveDraftNews = (project: Id, { id, agent }: Pick<Draft, 'id' | 'agent'>, what: What, now = Date.now()) =>
  change(project, now, (waiting) => void (waiting.draft = { id, what, ...(agent && { agent }), at: now }))

/** For an agent that hears it from a tool's answer. */
export async function forgetDraftNews(project: Id, draft: string): Promise<void> {
  if (!isNothing()) await change(project, Date.now(), (waiting) => void (waiting.draft?.id === draft && delete waiting.draft))
}

const isFor = (draft: DraftNews | undefined, agent: Agent) => draft !== undefined && (!draft.agent || draft.agent === agent)

/** Takes out that the maker posted a draft, for an agent that is about to be woken for it. */
export async function takePosted(project: Id, agent: Agent, now = Date.now()): Promise<boolean> {
  const isThere = ({ draft }: Waiting = {}) => isFor(draft, agent) && draft!.what === 'posted'
  // Mostly there is nothing, and that takes no turn.
  if (!isThere(read(now)[project.id])) return false
  return change(project, now, (waiting) => {
    if (!isThere(waiting)) return false
    delete waiting.draft
    waiting.told = now
    return true
  })
}

/** Whether the turn that ends now was for saying that a draft was posted. */
export async function wasTold(project: Id, now = Date.now()): Promise<boolean> {
  if (!read(now)[project.id]?.told) return false
  return change(project, now, (waiting) => {
    const { told } = waiting
    delete waiting.told
    return told !== undefined
  })
}

/** Antigravity's wait has to end, and can only do that quietly in a turn. The next one takes this out. */
export const leaveOver = (project: Id, now = Date.now()) => change(project, now, (waiting) => void (waiting.over = now))
export function hasNews({ id }: Id): boolean {
  const { draft, over } = read(Date.now())[id] ?? {}
  return !!draft || !!over
}

/**
 * Takes out what waits for this agent, so that nobody hears it twice. `question` is when that one was left. It stays while
 * an agent says that a draft was posted: that isn't the moment for another offer.
 */
export async function takeNews(project: Id, agent: Agent, withQuestion: boolean, now = Date.now()): Promise<{ question?: number; draft?: What }> {
  if (isNothing()) return {}
  return change(project, now, (waiting) => {
    const { question, draft, told } = waiting
    const asks = withQuestion && !told
    const isTheirs = isFor(draft, agent)
    if (asks) delete waiting.question
    if (isTheirs) delete waiting.draft
    if (agent === 'antigravity') delete waiting.over
    return { ...(asks && question && { question }), ...(isTheirs && { draft: draft!.what }) }
  })
}
