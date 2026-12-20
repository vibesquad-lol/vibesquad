import { cleanLink, computerRoutes, hasVisible, isProjectSlug, type MeReply, tidy } from '@vibesquad/core'
import { type Answer, type Args, asksAbout, describe, whyNot, working } from './answers.ts'
import { askSite, isConnected } from './api.ts'
import { checkText, markedIn } from './drafts.ts'
import { holding } from './lock.ts'
import { places } from './places.ts'
import { allProjects, linkProject, makeProject, onSite, projectFor, saveProject } from './projects.ts'
import { byName, LATER, siteProject } from './site.ts'
import { refusal, type Word, wordOf } from './words.ts'

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export async function setupProject(args: Args, folder: string): Promise<Answer> {
  const { name: givenName = '', description: givenDescription, link: givenLink, address } = args
  const name = tidy(givenName, 1000)
  if (!hasVisible(name) || [...name].length > 60) throw refusal('bad_name')
  checkText('name', name, 60)
  const description = givenDescription === undefined ? undefined : tidy(givenDescription, 1000)
  if (description !== undefined) {
    if ([...description].length > 280) throw refusal('bad_description')
    checkText('description', description, 280)
  }
  if (givenLink) checkText('link', givenLink, 2000)
  const link = givenLink?.trim() ? cleanLink(givenLink.trim()) : undefined
  if (link === null) throw refusal('bad_link')
  if (address !== undefined && !isProjectSlug(address)) throw refusal('bad_slug')

  const known = projectFor(folder)
  let theirs: MeReply | undefined
  if (known && onSite(known) && !known.gone && !sameName(known.name, name)) {
    // Only another project of theirs can take the place of one that is on the site.
    theirs = isConnected() ? await askSite<MeReply>('GET', computerRoutes.me, undefined, { quietly: true }).catch(() => undefined) : undefined
  }
  const project = await holding(places.connectLock(), () => {
    const now = projectFor(folder)
    const same = now && sameName(now.name, name) ? now : allProjects().find((one) => sameName(one.name, name))
    const isFixed = now && onSite(now) && !now.gone
    if (!same && isFixed && !(theirs && byName(theirs, name))) {
      throw refusal('other_name', { project: describe(now) }, 'This folder is already a project with another name, and it’s under project in this answer. ' +
        'The maker can change its name on its page. Use the name it has.')
    }
    const project = same ?? (now && !isFixed ? now : makeProject({ name, description: '', link: null }))
    if (!onSite(project) || project.gone) {
      Object.assign(project, {
        name, ...(description !== undefined && { description }), ...(link && { link }), ...(address && { address }), site: undefined, gone: undefined, mode: undefined,
      })
      saveProject(project)
    }
    linkProject(folder, project.id)
    return project
  })
  return working(project, folder, async (project) => {
    let why: Word | undefined = isConnected() ? undefined : 'not_connected'
    try {
      if (!why) await siteProject(project, false)
    } catch (error) {
      why = wordOf(error)
      if (!why || !LATER.includes(why)) throw error
    }
    // The site takes these only for a new project. This one was there already.
    const isIgnored = (description !== undefined && description !== project.description) || (link !== undefined && link !== project.link)
    const marked = [
      ...markedIn('name', project.name), ...markedIn('description', project.description ?? ''), ...markedIn('link', project.link ?? ''),
    ]
    return {
      ok: true, project: describe(project), marked, ...whyNot(why),
      next: (onSite(project) ? 'This folder is that project on VibeSquad now. A project made from here is seen by the maker alone, until they post about it or open it on VibeSquad. Drafts for it come from preview_draft (vibesquad draft preview).'
        : `${why && why !== 'not_connected' ? `The project is saved on this computer only for now. ${refusal(why).message}`
          : 'This is saved on this computer only, until the maker connects it.'} Write a draft with preview_draft (vibesquad draft preview).`) +
        (isIgnored ? ' It was already there, so the description and link you gave were not used. The maker can change those on the project’s page.' : '') +
        asksAbout(marked, 'on a page that others may see later'),
    }
  })
}
