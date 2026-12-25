import { type Dirent, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'

// What looks like a project, by the names in a folder. Nothing is opened, and no link is followed: it can go anywhere.

/** Never someone's project: what tools put there. */
const NOT_THEIRS = /^(\..*|node_modules|bower_components|vendor|venv|env|__pycache__|site-packages|dist|build|out|target|Pods|DerivedData|Library|Applications)$/i
/** Says that everything in the folder is one project. */
const WHOLE = /^(package\.json|pyproject\.toml|requirements\.txt|setup\.py|Cargo\.toml|go\.mod|Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?|deno\.jsonc?|mix\.exs|pubspec\.yaml|Package\.swift|CMakeLists\.txt|Makefile|platformio\.ini|project\.godot|index\.html)$|\.(xcodeproj|xcworkspace|sln|csproj|uproject)$/i
const CODE = /\.(ino|ipynb|py|js|ts|jsx|tsx|html|css|vue|svelte|astro|rb|go|rs|swift|c|cpp|java|kt|lua|php|scad|blend|pde)$/i
export const README = /^readme(\.(md|mdx|markdown|txt|rst))?$/i
/** What people call the parts of one project. */
const PART = /^(web|website|site|api|app|apps|server|client|front-?end|back-?end|mobile|ios|android|desktop|cli|core|common|shared|lib|libs|src|source|sources|packages|modules|crates|plugins|components|services|functions|infra|scripts|tools|tests?|spec|examples?|docs?|assets|images?|img|media|public|static|styles?|css|js|data|config|db|database|supabase|firmware|hardware)$/i

export const list = (folder: string): Dirent[] => {
  try {
    return readdirSync(folder, { withFileTypes: true })
  } catch {
    return []
  }
}
const some = (names: Dirent[], what: RegExp) => names.some((one) => !one.isSymbolicLink() && what.test(one.name))
export const isRepo = (names: Dirent[]) => names.some((one) => one.name === '.git' && (one.isDirectory() || one.isFile()))
/** With a history of its own. A worktree and a part that git keeps for another repo have a file there. */
const hasHistory = (names: Dirent[]) => names.some((one) => one.name === '.git' && one.isDirectory())
export const isWhole = (names: Dirent[]) => some(names, WHOLE)
/** Says something about itself, and isn't only a folder with some code. */
const isOwn = (names: Dirent[]) => isRepo(names) || isWhole(names) || some(names, README)
export const looksLikeOne = (names: Dirent[]) => isOwn(names) || some(names, CODE)
export const looksLikeProject = (folder: string) => looksLikeOne(list(folder))
export const foldersIn = (names: Dirent[]) => names.filter((one) => one.isDirectory() && !NOT_THEIRS.test(one.name))

export type Seen = { folder: string; names: Dirent[] }
/** Whether a folder without a repo only holds these projects, or is one that they are the parts of. */
export function onlyHolds(names: Dirent[], below: Seen[]): boolean {
  if (isRepo(names)) return false
  if (below.some((one) => hasHistory(one.names)) || !looksLikeOne(names)) return true
  // Among projects, a loose file is only a loose file.
  return !isWhole(names) && !some(names, README) && below.filter((one) => isOwn(one.names) && !PART.test(nameOf(one.folder))).length > 1
}
const nameOf = (path: string) => path.slice(path.lastIndexOf(sep) + 1)

/** The projects that somebody keeps together in one repo, up to two levels down. None for a repo that is one project. */
export function projectsInRepo(top: string): Seen[] {
  const names = list(top)
  const seen = (at: string, inside: Dirent[]): Seen[] => foldersIn(inside).map(({ name }) => ({ folder: join(at, name), names: list(join(at, name)) }))
  const all = seen(top, names).filter(({ folder }) => !PART.test(nameOf(folder)))
    .flatMap((one) => (looksLikeOne(one.names) ? [one] : seen(one.folder, one.names).filter(({ folder, names }) => looksLikeOne(names) && !PART.test(nameOf(folder)))))
  const repos = all.filter((one) => hasHistory(one.names))
  if (isWhole(names)) return repos
  return repos.length || all.filter((one) => isOwn(one.names)).length > 1 ? all : []
}

/** The project that `here` is in, when `root` keeps it beside others. Null when it's a part of the one that `root` is. */
const besideOthers = (here: string, root: string) => (here === root ? null : projectsInRepo(root).find((one) => isIn(here, one.folder))?.folder ?? null)

/** The same before anyone said what `root` is, so also for a single project in there. `unclear`: it can be both. */
export function partOf(here: string, root: string): { own?: string; unclear?: boolean } {
  const own = besideOthers(here, root)
  if (own) return { own }
  const top = list(root)
  const steps: string[] = []
  for (let up = here; up !== root && isIn(up, root); up = dirname(up)) steps.unshift(up)
  if (!steps.length || isWhole(top) || steps.some((one) => PART.test(nameOf(one)))) return {}
  const found = steps.find((one) => isOwn(list(one)) || (looksLikeProject(one) && !some(top, CODE)))
  return found ? { own: found } : { unclear: true }
}

export const isIn = (folder: string, inside: string) => folder === inside || folder.startsWith(inside.endsWith(sep) ? inside : inside + sep)

/** As the disk writes it, also when capitals were typed another way. A Mac also shows its own disk under /System/Volumes/Data. */
export function truePath(path: string): string {
  let real = resolve(path)
  try {
    real = realpathSync.native(real)
  } catch {
    // It isn't there.
  }
  return real.replace(/^\/System\/Volumes\/Data(?=\/|$)/, '') || '/'
}

/** True for /, a whole disk, the home folder and every folder that it is in, whatever way they are written. */
export function isWide(path: string): boolean {
  const real = truePath(path)
  if (real === '/' || dirname(real) === '/Volumes' || /^\/System(\/Volumes)?$/.test(real)) return true
  const idOf = (one: string) => {
    const stat = statSync(one, { throwIfNoEntry: false })
    return stat && `${stat.dev} ${stat.ino}`
  }
  const id = idOf(real)
  for (let up = truePath(homedir()); ; up = dirname(up)) {
    if (up === real || (id && idOf(up) === id)) return true
    if (dirname(up) === up) return false
  }
}
