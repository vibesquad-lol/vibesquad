import { randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { readJson, writeJson } from './files.ts'
import { homeState, kindOf, listOurs, PROJECT } from './folder.ts'
import { git, hasOwnSettings, SETTING } from './git.ts'
import { isIn, isWide } from './looks.ts'
import { apiAddress, places } from './places.ts'
import { refusal } from './words.ts'

export type Project = {
  /** The helper's own. It never changes, and the site doesn't know it. */
  id: string
  /** Where it was seen, so uninstall can take the setting out again. */
  folders: string[]
  /** True for a folder without git, which is known by where it is. */
  plain?: boolean
  name: string
  /** When it was set up here. */
  since?: number
  /** What the maker chose on the site, as the server said last. */
  mode?: 'off' | 'ask' | 'auto'
  /** Not there for a project that was made elsewhere. */
  description?: string
  link?: string | null
  /** The address to ask for on the site, when it isn't the one the name gives. */
  address?: string
  /** The project on the site, once it's there. */
  site?: { api: string; id: string; slug: string }
  /** True when the site no longer has it. It isn't made again without someone asking for it. */
  gone?: boolean
}

export const projectPath = (id: string, ...names: string[]) => join(places.projects(), id, ...names)

/** Null unless it's ours. Nothing is read through a link. */
export function readProject(id: string): Project | null {
  if (!PROJECT.test(id) || !listOurs('projects').includes(id)) return null
  const project = readJson<Project>(projectPath(id, 'project.json'))
  if (project?.id !== id || !Array.isArray(project.folders) || typeof project.name !== 'string') return null
  return project
}

export const saveProject = (project: Project) => writeJson(projectPath(project.id, 'project.json'), project)

export const allProjects = () => listOurs('projects').flatMap((id) => readProject(id) ?? [])

/** The project on the site, when it was made there by the address in use now. */
export const onSite = ({ site }: Project) => (site?.api === apiAddress() ? site : undefined)


export function realpath(folder: string): string {
  try {
    return realpathSync(folder)
  } catch {
    return resolve(folder)
  }
}

/** `top` is this worktree. `main` is the folder that stays when a worktree goes, and `records` the .git folder they share. */
export function repoOf(folder: string): { top: string; main: string; records: string } | null {
  // On a Mac without Apple's tools, running git only opens a window that offers them.
  let up = folder
  while (kindOf(join(up, '.git')) === 'nothing') {
    if (dirname(up) === up) return null
    up = dirname(up)
  }
  if (!hasOwnSettings(join(up, '.git'))) return null
  const { ok, stdout } = git(folder, 'rev-parse', '--show-toplevel', '--git-common-dir')
  const [top, common] = stdout.split('\n')
  // Some people keep their home folder's settings in git. Everything in it would be one project.
  if (!ok || !top || !common || isWide(top)) return null
  const shared = realpath(resolve(folder, common))
  return { top: realpath(top), main: basename(shared) === '.git' ? dirname(shared) : shared, records: shared }
}

/** The project this folder is part of, or null when nobody said yet. */
export const projectFor = (folder: string): Project | null => projectAndRecords(folder).project

/** `root` is the whole of it. `records` is where git keeps the records of this folder's repo, when it's in one. */
export function projectAndRecords(folder: string): { project: Project | null; root?: string; records?: string } {
  const here = realpath(folder)
  const repo = repoOf(here)
  const records = repo?.records
  const [plain] = allProjects().filter(({ plain }) => plain).flatMap((project) => project.folders
    .filter((one) => isIn(here, one) && (!repo || isIn(one, repo.top))).map((root) => ({ project, root })))
    .sort((a, b) => b.root.length - a.root.length)
  if (repo && !(plain && plain.root !== repo.top)) {
    const { ok, stdout } = git(here, 'config', '--local', '--get', SETTING)
    const project = ok && readProject(stdout.trim())
    if (project) return { project, root: repo.top, records }
  }
  return plain ? { ...plain, records } : { project: null, records }
}

/** True when the file really is in the same project folder as `folder`, also after following links. */
export function isInside(folder: string, file: string): boolean {
  const here = realpath(folder)
  return isIn(realpath(file), repoOf(here)?.top ?? here)
}

/** Remembers that this folder is this project. `only` is for one that is kept beside others in a repo: then the rest of it isn't. */
export function linkProject(folder: string, id: string, only?: string | null): void {
  const here = realpath(folder)
  if (isWide(here)) throw refusal('not_a_project')
  const project = readProject(id)
  if (!project) throw refusal('no_project')
  if (only) return addFolder(project, only, true)
  const repo = repoOf(here)
  // The setting goes in after the folder is written down, so uninstall always knows about it.
  addFolder(project, repo?.main ?? here, !repo)
  if (repo && !git(here, 'config', '--local', SETTING, id).ok) throw refusal('git_refused')
}

/** A repo can be moved and still be known, and uninstall has to find it there. */
export function rememberFolder(project: Project, folder: string): void {
  const repo = repoOf(realpath(folder))
  if (repo && !project.plain && !project.folders.includes(repo.main)) addFolder(project, repo.main)
}

function addFolder(project: Project, folder: string, plain = project.plain): void {
  if (project.folders.includes(folder) && project.plain === (plain || undefined)) return
  project.folders = [...new Set([...project.folders, folder])]
  project.plain = plain || undefined
  saveProject(project)
}

/** Keeps what the maker chose for it, for the hook, which can't ask the server. */
export function noteMode(project: Project, mode: Project['mode']): void {
  if (!mode || project.mode === mode) return
  project.mode = mode
  saveProject(project)
}

export function makeProject(about: Pick<Project, 'name' | 'description' | 'link' | 'address'>): Project {
  if (homeState() !== 'ours') throw refusal('not_set_up')
  const project: Project = { id: randomUUID(), folders: [], since: Date.now(), ...about }
  mkdirSync(projectPath(project.id), { recursive: true, mode: 0o700 })
  saveProject(project)
  return project
}
