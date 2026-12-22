import { computerRoutes, type MeReply } from '@vibesquad/core'
import { askSite, connect, isConnected } from './api.ts'
import { type Link, noteConnected, startLink, updateLink } from './connect.ts'
import { currentDraft, type Draft, startOver } from './drafts.ts'
import { holding } from './lock.ts'
import { siteAddress } from './places.ts'
import { noteMode, onSite, type Project, projectPath, readProject, saveProject } from './projects.ts'
import { draftPage, idIn, markReady, postPage, sync } from './site.ts'
import { refusal, wordOf } from './words.ts'

/** What the desk does once the maker pressed Connect. `code` is what the Connect page gave the browser. */
export async function finishConnect({ state, verifier, project }: Link, code?: string): Promise<void> {
  await startLink(state)
  // Someone can have clicked Connect for two links.
  if (!isConnected()) {
    if (!code || !verifier) throw refusal('code_old')
    await noteConnected(await connect(code, verifier))
  }
  await updateLink(state, { verifier: undefined })
  // A link from setup only connects, and Get started shows what comes next.
  if (!project) return updateLink(state, { status: 'done', goTo: '/start' })
  const me = await askSite<MeReply>('GET', computerRoutes.me)
  const goTo = await holding(projectPath(project, 'lock'), () => bring(project, me))
  await updateLink(state, { status: 'done', goTo })
}

/** Puts the draft on the site, ready to post. Returns its page there. */
async function bring(id: string, me: MeReply): Promise<string> {
  const project = readProject(id)
  if (!project) throw refusal('no_draft')
  const draft = currentDraft(project)
  if (!draft) throw refusal('no_draft')
  const known = onSite(project)
  noteMode(project, me.projects.find(({ id }) => id === known?.id)?.mode)
  if (project.gone || (known && !me.projects.some((one) => one.id === known.id))) {
    // Another account than before, or a project that was deleted. They asked to post this one, so it's made again.
    forgetSite(project, draft)
  }
  if (draft.site?.posted) return pathOf(postPage(draft))
  if (!draft.site?.handEdited) {
    const synced = await sync(project, draft, { adopt: false }).catch((error) => {
      throw wordOf(error) === 'draft_changed' && idIn(error) ? refusal('other_draft') : error
    })
    if (synced.at === 'here') throw refusal(synced.why)
    if (synced.at === 'gone') throw refusal('draft_gone')
    if (draft.site?.posted) return pathOf(postPage(draft))
  }
  await markReady(project, draft)
  return pathOf(draftPage(draft))
}

function forgetSite(project: Project, draft: Draft): void {
  Object.assign(project, { site: undefined, gone: undefined, address: undefined, mode: undefined })
  saveProject(project)
  startOver(project, draft)
}

const pathOf = (address: string) => address.slice(siteAddress().length)
