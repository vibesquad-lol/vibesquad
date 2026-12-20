import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { disconnect } from './api.ts'
import { claudeWorks, isInClaude, removePlugin } from './claude.ts'
import { stopDesk } from './desk.ts'
import { hasUnsent } from './drafts.ts'
import { emptyHomeFolder, homeState, kindOf, listOurs, removeHomeFolder } from './folder.ts'
import { git, hasOwnSettings, SETTING } from './git.ts'
import type { Talk } from './install.ts'
import { deleteKeyFiles, emptyKeychain, hasAnyKey, type KeyOptions } from './keys.ts'
import { oneAtATime } from './lock.ts'
import { log } from './log.ts'
import { takeRulesOut } from './permissions.ts'
import { homeFolder, places, show, siteAddress } from './places.ts'

export type UninstallReply = { ok: boolean; left: string[] }

/** Returns null when the person says no. */
export async function uninstall({ say, ask }: Talk, keyOptions: KeyOptions = {}): Promise<UninstallReply | null> {
  const home = homeFolder()
  const isTheirs = homeState(home) === 'not ours'
  if (nothingIsHere(keyOptions)) {
    removeHomeFolder()
    say(`VibeSquad isn't on this computer.${isTheirs ? ` What is at ${show(home)} is something else, so it was left alone.` : ''}`)
    return { ok: true, left: [] }
  }
  if (ask) {
    say('This takes the VibeSquad plugin out of Claude Code, deletes the helper and everything it saved here, and\ndisconnects this computer from your account.\n\nYour posts, projects and drafts on VibeSquad stay, and everyone who can see them now still can.\nDrafts that Claude Code wrote still go seven days after their last change.\n')
    const drafts = unsentDrafts()
    if (drafts === 1) say('You have 1 draft that was never sent, or not all of it. It will be gone.\n')
    if (drafts > 1) say(`You have ${drafts} drafts that were never sent, or not all of them. They will be gone.\n`)
    if (!(await ask('Take VibeSquad off this computer?', false))) return null
  }

  const left: string[] = []
  let started = false
  const work = async () => {
    started = true
    await removeEverything(left, keyOptions)
  }
  if (isTheirs) {
    await work()
    left.push(`${show(home)}, because it has something else in it. It was left alone.`)
  } else {
    try {
      await oneAtATime(say, work)
    } catch (error) {
      // Only a folder that can't be written to has no lock to take. Everything outside it can still go.
      if (started || !['EACCES', 'EPERM', 'EROFS'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
      await work()
    }
    removeHomeFolder()
    // It was looked at while nothing else could work in it, so what is there now is either empty or new.
    const isNew = kindOf(places.lock()) !== 'nothing' || homeState(home) === 'ours'
    if (!left.length && isNew) {
      say('VibeSquad was taken off this computer, and is being set up again in another window.')
      return { ok: true, left }
    }
    if (!left.length && kindOf(home) === 'folder') left.push(`${show(home)}, which is empty. To remove it, run: rmdir ${show(home)}`)
  }
  if (left.length) say(`Most of VibeSquad is gone. This is left:\n\n${left.join('\n\n')}`)
  else say('VibeSquad is off this computer. Restart Claude Code to finish.')
  return { ok: !left.length, left }
}

function nothingIsHere(keyOptions: KeyOptions): boolean {
  const state = homeState()
  if (state === 'ours' || (state === 'empty' && kindOf(places.lock()) !== 'nothing')) return false
  try {
    return !hasAnyKey(keyOptions) && (!claudeWorks() || !isInClaude())
  } catch {
    return false
  }
}

/** Does every step, also when one before it failed. Adds a line to `left` for each thing that is still there. */
async function removeEverything(left: string[], keyOptions: KeyOptions): Promise<void> {
  const step = async (whenItFails: string, work: () => string[] | void | Promise<string[] | void>) => {
    try {
      left.push(...(await work() ?? []))
    } catch (error) {
      log('uninstall', (error as Error).message)
      left.push(whenItFails)
    }
  }
  // First, so it can't save a key or a draft while the rest goes.
  await step('A small VibeSquad program may still be running. It stops by itself within a day.', stopDesk)
  await step(`This computer on your account. To disconnect it, go to Settings: ${siteAddress()}/settings`, () => disconnect(keyOptions))
  await step('The key in your keychain. To remove it, open Keychain Access, search for vibesquad.lol, and delete it.', () => emptyKeychain(keyOptions))
  await step(`The key in ${show(places.keys())}, because it couldn't be deleted.`, deleteKeyFiles)
  for (const project of projects()) {
    await step(`The setting vibesquad.project in ${show(project.folder)}.`, () => forgetProject(project))
  }
  await step('The plugin in Claude Code. To remove it, run: claude plugin marketplace remove vibesquad', removePlugin)
  await step('The rules that let Claude Code write drafts without asking, in its settings.', takeRulesOut)
  await step(`${show(homeFolder())}, because it couldn't be deleted.`, emptyHomeFolder)
}

type Project = { id: string; folder: string }

function projects(): Project[] {
  return listOurs('projects').flatMap((name) => {
    try {
      const { id, folders } = JSON.parse(readFileSync(join(places.projects(), name, 'project.json'), 'utf8'))
      if (typeof id !== 'string' || !Array.isArray(folders)) return []
      return [...new Set(folders)].filter((folder) => typeof folder === 'string').map((folder) => ({ id, folder }))
    } catch {
      return []
    }
  })
}

/** Takes the `vibesquad.project` setting out of a repo. */
function forgetProject({ id, folder }: Project): string[] {
  const dotGit = join(folder, '.git')
  // Nothing was put in settings that aren't the repo's own.
  if (kindOf(folder) === 'nothing' || (kindOf(dotGit) !== 'nothing' && !hasOwnSettings(dotGit))) return []
  const setting = git(folder, 'config', '--local', '--get-all', SETTING)
  if (setting.code === 1 || /not a git repository|only be used inside a git repository/.test(setting.output)) return []
  // The folder can be inside another repo by now, with a project of its own.
  if (setting.ok && !setting.stdout.split('\n').includes(id)) return []
  const { ok, output } = git(folder, 'config', '--local', '--unset-all', SETTING)
  if (ok) return []
  log('uninstall', `git config: ${output}`)
  return [`A setting in one project. To remove it, run: git -C ${show(folder)} config --unset-all vibesquad.project`]
}

const unsentDrafts = () => listOurs('projects').filter(hasUnsent).length
