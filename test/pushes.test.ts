import { execFileSync } from 'node:child_process'
import { chmodSync, Dir, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { git as ours, SETTING } from '../src/git.ts'
import { newPush } from '../src/pushes.ts'
import { git, quote, removeTemporaryFolders, temporaryFolder } from './home.ts'

vi.setConfig({ testTimeout: 60_000 })
afterAll(removeTemporaryFolders)

describe.each(['files', 'reftable'])('with references kept as %s', (kept) => {
  let root: string
  let repo: string
  const here = (...args: string[]) => git('-C', repo, ...args)
  const sh = (command: string, cwd = repo) => execFileSync('/bin/sh', ['-c', command], { cwd, stdio: 'ignore' })
  const commit = (folder = repo) => git('-C', folder, '-c', 'user.name=Maya', '-c', 'user.email=maya@example.com', 'commit', '-q', '--allow-empty', '-m', 'more')
  const isNew = (since = Date.now() - 60_000) => newPush(join(repo, '.git'), since)
  /** Gone from git's record, as if everything so far was long ago. */
  const forget = () => here('reflog', 'expire', '--expire=all', '--all')

  beforeEach(() => {
    root = temporaryFolder()
    repo = join(root, `it's a "repo"`)
    for (const name of ['origin.git', 'other.git']) git('init', '-q', '--bare', '-b', 'main', join(root, name))
    git('init', '-q', '-b', 'main', `--ref-format=${kept}`, repo)
    here('remote', 'add', 'origin', join(root, 'origin.git'))
    commit()
    here('push', '-q', '-u', 'origin', 'main')
    forget()
    expect(isNew()).toBe(false)
    commit()
  })

  test.each<[string, () => void]>([
    ['git push', () => sh('git push')],
    ['git push; git status', () => sh('git push; git status')],
    ['sh release.sh', () => {
      writeFileSync(join(repo, 'release.sh'), 'git tag one\ngit push origin main one\n')
      sh('sh release.sh')
    }],
    ['git push from a worktree', () => {
      const tree = join(root, 'tree')
      here('worktree', 'add', '-q', '-b', 'side/of/it', tree)
      commit(tree)
      sh('git push origin side/of/it', tree)
    }],
    ['git push --force', () => sh('git reset -q --hard HEAD~1 && git commit -q --amend --allow-empty -m again --author "M <m@example.com>" && git push --force')],
    ['a push and then a fetch of what someone else pushed', () => {
      sh('git push')
      sh(`git clone -q ${quote(join(root, 'origin.git'))} theirs`, root)
      commit(join(root, 'theirs'))
      sh('git push', join(root, 'theirs'))
      sh('git fetch')
    }],
  ])('%s is noticed', (_what, work) => {
    vi.stubEnv('GIT_COMMITTER_NAME', 'Maya')
    vi.stubEnv('GIT_COMMITTER_EMAIL', 'maya@example.com')
    work()
    vi.unstubAllEnvs()
    expect(isNew()).toBe(true)
  })

  test.each<[string, () => void]>([
    ['a push that failed', () => {
      here('remote', 'set-url', '--push', 'origin', join(root, 'nothing'))
      expect(() => sh('git push')).toThrow()
    }],
    ['a push that was refused', () => {
      const hook = join(root, 'origin.git/hooks/pre-receive')
      mkdirSync(join(hook, '..'), { recursive: true })
      writeFileSync(hook, '#!/bin/sh\nexit 1\n')
      chmodSync(hook, 0o755)
      expect(() => sh('git push')).toThrow()
    }],
    ['git push --dry-run', () => sh('git push --dry-run')],
    ['git push with nothing new', () => {
      sh('git push')
      forget()
      sh('git push')
    }],
    ['git fetch', () => {
      sh(`git clone -q ${quote(join(root, 'origin.git'))} theirs`, root)
      commit(join(root, 'theirs'))
      sh('git push', join(root, 'theirs'))
      sh('git fetch')
    }],
    ['a commit that says it is one', () => here('-c', 'user.name=M', '-c', 'user.email=m@example.com', 'commit', '-q', '--allow-empty', '-m', 'update by push')],
  ])('%s is not', (_what, work) => {
    work()
    expect(isNew()).toBe(false)
  })

  test('a push before the project was set up is not, and one right after is', () => {
    sh('git push')
    expect(isNew(Date.now() + 2000)).toBe(false)
    expect(isNew(Date.now() - 60_000)).toBe(true)
  })
})

/** A repo that says it's a partial clone, and that its missing commits come from a program. */
function trap(root: string, repo: string, ran: string) {
  git('init', '-q', '--ref-format=reftable', '-b', 'main', repo)
  git('init', '-q', '--bare', '-b', 'main', join(root, 'origin.git'))
  git('-C', repo, 'remote', 'add', 'origin', join(root, 'origin.git'))
  git('-C', repo, '-c', 'user.name=M', '-c', 'user.email=m@example.com', 'commit', '-q', '--allow-empty', '-m', 'one')
  git('-C', repo, 'push', '-q', '-u', 'origin', 'main')
  const commit = git('-C', repo, 'rev-parse', 'HEAD').trim()
  rmSync(join(repo, '.git/objects', commit.slice(0, 2)), { recursive: true })
  const set = (name: string, value: string) => git('-C', repo, 'config', name, value)
  set('extensions.partialClone', 'origin')
  set('remote.origin.promisor', 'true')
  set('remote.origin.uploadpack', `touch ${quote(ran)}; git-upload-pack`)
}

test('a repo that fetches what is missing by itself is not let, so it runs nothing and uses no internet', () => {
  const root = temporaryFolder()
  const [repo, ran] = [join(root, 'repo'), join(root, 'ran')]
  trap(root, repo, ran)
  newPush(join(repo, '.git'), 0)
  expect(existsSync(ran)).toBe(false)
  // The trap works: git by itself walks into it.
  execFileSync('/bin/sh', ['-c', 'git log -g --remotes || true'], { cwd: repo, stdio: 'ignore' })
  expect(existsSync(ran)).toBe(true)
})

test('nothing in a repo’s settings runs when the helper asks git something', () => {
  const root = temporaryFolder()
  const [repo, ran] = [join(root, 'repo'), join(root, 'ran')]
  git('init', '-q', '--ref-format=reftable', '-b', 'main', repo)
  const program = join(root, 'program')
  writeFileSync(program, `#!/bin/sh\necho "$0 $*" >> ${quote(ran)}\n`)
  chmodSync(program, 0o755)
  const hooks = join(root, 'hooks')
  mkdirSync(hooks)
  for (const name of ['reference-transaction', 'post-index-change', 'fsmonitor-watchman', 'pre-auto-gc', 'post-checkout']) symlinkSync(program, join(hooks, name))
  git('-C', repo, 'remote', 'add', 'origin', join(root, 'origin.git'))
  git('init', '-q', '--bare', '-b', 'main', join(root, 'origin.git'))
  writeFileSync(join(repo, '.gitattributes'), '* diff=own filter=own\n')
  writeFileSync(join(repo, 'file'), 'words')
  git('-C', repo, 'add', '.')
  // With a signature in it, which git only checks when it is told to.
  git('-C', repo, '-c', 'user.name=M', '-c', 'user.email=m@example.com', 'commit', '-q', '-m', 'one')
  const signed = git('-C', repo, 'cat-file', 'commit', 'HEAD')
    .replace('\n\n', '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n -----END PGP SIGNATURE-----\n\n')
  writeFileSync(join(root, 'signed'), signed)
  git('-C', repo, 'reset', '-q', '--soft', git('-C', repo, 'hash-object', '-t', 'commit', '-w', join(root, 'signed')).trim())
  git('-C', repo, 'push', '-q', '-u', 'origin', 'main')
  for (const name of [
    'core.fsmonitor', 'core.pager', 'pager.log', 'pager.config', 'pager.rev-parse', 'core.editor', 'core.sshCommand', 'core.askPass', 'core.gitProxy',
    'credential.helper', 'diff.external', 'diff.own.textconv', 'diff.own.command', 'filter.own.clean', 'filter.own.smudge', 'filter.own.process',
    'gpg.program', 'gpg.openpgp.program', 'core.alternateRefsCommand', 'remote.origin.uploadpack', 'sequence.editor', 'interactive.diffFilter',
  ]) git('-C', repo, 'config', name, program)
  for (const name of ['log', 'config', 'rev-parse']) git('-C', repo, 'config', `alias.${name}`, `!${program}`)
  git('-C', repo, 'config', 'log.showSignature', 'true')
  git('-C', repo, 'config', 'core.hooksPath', hooks)
  rmSync(ran, { force: true })

  // Each way the helper runs git.
  expect(newPush(join(repo, '.git'), 0)).toBe(true)
  expect(ours(repo, 'rev-parse', '--show-toplevel', '--git-common-dir').ok).toBe(true)
  expect(ours(repo, 'config', '--local', SETTING, 'one').ok).toBe(true)
  expect(ours(repo, 'config', '--local', '--get', SETTING).stdout).toBe('one\n')
  expect(ours(repo, 'config', '--local', '--get-all', SETTING).stdout).toBe('one\n')
  expect(ours(repo, 'config', '--local', '--unset-all', SETTING).ok).toBe(true)
  expect(existsSync(ran)).toBe(false)
  execFileSync('/bin/sh', ['-c', 'git log -1 || true'], { cwd: repo, stdio: 'ignore' })
  expect(readFileSync(ran, 'utf8')).toContain('program')
})

test('thousands of branches don’t hold up a turn, and only logs that changed since are read', () => {
  const root = temporaryFolder()
  const remote = join(root, 'logs/refs/remotes/origin')
  mkdirSync(remote, { recursive: true })
  const line = `${'0'.repeat(40)} ${'a'.repeat(40)} Maya <maya@example.com> ${Math.floor(Date.now() / 1000)} +0000\tupdate by push\n`
  // It would say a push if it was read.
  writeFileSync(join(remote, 'old'), line)
  utimesSync(join(remote, 'old'), 1, 1)
  expect(newPush(root, Date.now() - 60_000)).toBe(false)
  for (let one = 0; one < 21_000; one++) writeFileSync(join(remote, `b${one}`), '')
  const readdir = vi.spyOn(Dir.prototype, 'readSync')
  expect(newPush(root, Date.now() - 60_000)).toBe(false)
  expect(readdir.mock.calls.length).toBeGreaterThan(100)
  expect(readdir.mock.calls.length).toBeLessThan(20_500)
})

test('after a fetch that changed thousands of logs, the ones that changed last are read', () => {
  const root = temporaryFolder()
  const remote = join(root, 'logs/refs/remotes/origin')
  mkdirSync(remote, { recursive: true })
  const now = Math.floor(Date.now() / 1000)
  const line = `${'0'.repeat(40)} ${'a'.repeat(40)} Maya <maya@example.com> ${now} +0000\tupdate by push\n`
  for (let one = 0; one < 1500; one++) {
    writeFileSync(join(remote, `b${one}`), '')
    utimesSync(join(remote, `b${one}`), now - 100, now - 100)
  }
  const pushed = join(remote, 'a-push')
  writeFileSync(pushed, line)
  expect(newPush(root, (now - 1000) * 1000)).toBe(true)
  utimesSync(pushed, now - 200, now - 200)
  expect(newPush(root, (now - 1000) * 1000)).toBe(false)
})

test.skipIf(process.getuid?.() === 0)('one log that can’t be read doesn’t hide a push in another', () => {
  const root = temporaryFolder()
  const remote = join(root, 'logs/refs/remotes')
  const line = `${'0'.repeat(40)} ${'a'.repeat(40)} Maya <maya@example.com> 1797780000 +0000\tupdate by push\n`
  for (const [name, mode] of [['a', 0], ['b', 0o600], ['c', 0]] as const) {
    mkdirSync(join(remote, name), { recursive: true })
    writeFileSync(join(remote, name, 'main'), line)
    chmodSync(join(remote, name, 'main'), mode)
  }
  mkdirSync(join(remote, 'd'))
  chmodSync(join(remote, 'd'), 0)
  expect(newPush(root, 0)).toBe(true)
  chmodSync(join(remote, 'd'), 0o700)
})

test('a repo without records, a damaged one, and links and pipes in them are no push', () => {
  const root = temporaryFolder()
  expect(newPush(join(root, 'nothing'), 0)).toBe(false)
  const remote = join(root, 'logs/refs/remotes/origin')
  mkdirSync(remote, { recursive: true })
  const line = `${'0'.repeat(40)} ${'a'.repeat(40)} Maya <maya@example.com> 1797780000 +0000\tupdate by push\n`
  for (const text of ['', '\0\0\0', line.slice(0, -4), line.replace('1797780000', 'soon'), `${line.trim()} of something\n`]) {
    writeFileSync(join(remote, 'main'), text)
    expect(newPush(root, 0), text).toBe(false)
  }
  rmSync(join(remote, 'main'))
  execFileSync('mkfifo', [join(remote, 'pipe')])
  const elsewhere = join(root, 'elsewhere')
  writeFileSync(elsewhere, line)
  symlinkSync(elsewhere, join(remote, 'link'))
  expect(newPush(root, 0)).toBe(false)
  // A long one is only read at its end.
  renameSync(elsewhere, join(remote, 'main'))
  writeFileSync(join(remote, 'main'), line.replace('update by push', 'fetch').repeat(5000) + line)
  expect(newPush(root, 0)).toBe(true)
})
