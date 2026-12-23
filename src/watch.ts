import { statSync } from 'node:fs'
import { computerRoutes, type DraftReply, type MeReply } from '@vibesquad/core'
import { askSite, isConnected } from './api.ts'
import { type Draft, drafts, forgetDraft } from './drafts.ts'
import { readJson, writeJson } from './files.ts'
import { holding } from './lock.ts'
import { leaveDraftNews } from './news.ts'
import { allProjects, type Project, projectPath, readProject } from './projects.ts'
import { readSite, takeIn } from './site.ts'

// Whether the maker posted or deleted a draft, also when they did it from its link and told nobody. The tools do this while
// an agent is open, and what they find waits in news.ts. Nobody hears it when it doesn't work.

const MINUTE = 60_000
export const LOOK_EVERY = 20_000
/** How long to wait between two looks, for a draft that last changed this long ago. */
const PAUSES: [age: number, pause: number][] = [[15 * MINUTE, LOOK_EVERY], [120 * MINUTE, 2 * MINUTE], [24 * 60 * MINUTE, 10 * MINUTE]]
/** A look that starts a moment early is still the next one. */
const EARLY = 1000
const ASK = { timeout: 5000, quietly: true }

const openOnSite = (project: Project) => drafts(project).find(({ site }) => site && !site.posted)

export async function lookAtDrafts(now = Date.now()): Promise<void> {
  try {
    for (const project of allProjects()) await lookAt(project, now).catch(() => {})
  } catch {
    // The next look is another chance.
  }
}

async function lookAt(project: Project, now: number): Promise<void> {
  const draft = openOnSite(project)
  if (!draft || !isTime(project, now) || !isConnected()) return
  // All agents that are open look, so one of them does it for the others.
  writeJson(lookedFile(project), { at: now })
  // Without the project's lock, so that a slow answer never keeps a tool waiting.
  const theirs = await readSite(draft.id, ASK)
  if (theirs ? theirs.status !== 'posted' : !await canSee(draft)) return
  await holding(projectPath(project.id, 'lock'), () => settle(project.id, draft, theirs), 5000)
}

/** The site also doesn't find the draft when this computer is connected to another account now. */
async function canSee({ site }: Draft): Promise<boolean> {
  const { projects } = await askSite<MeReply>('GET', computerRoutes.me, undefined, ASK)
  return projects.some(({ id }) => id === site!.project)
}

const lookedFile = ({ id }: Project) => projectPath(id, 'looked.json')

function isTime(project: Project, now: number): boolean {
  const age = now - statSync(projectPath(project.id, 'sent.json')).mtimeMs
  const pause = PAUSES.find(([most]) => age < most)?.[1]
  const { at } = readJson<{ at?: number }>(lookedFile(project)) ?? {}
  return pause !== undefined && (typeof at !== 'number' || at > now || now - at >= pause - EARLY)
}

/** Saves what was found, now that nobody else can change the draft. `theirs` is null when the maker deleted it. */
async function settle(id: string, { id: seen }: Draft, theirs: DraftReply | null): Promise<void> {
  const project = readProject(id)
  const draft = project && openOnSite(project)
  // A tool was first, and its own answer said so.
  if (!project || draft?.id !== seen) return
  // First, because nobody looks again after the rest is saved. When this doesn't work, the next look tells it.
  await leaveDraftNews(project, draft, theirs ? 'posted' : 'deleted')
  if (theirs) await takeIn(project, draft, theirs)
  else forgetDraft(project, draft)
}
