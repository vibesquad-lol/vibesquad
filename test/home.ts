import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  accessSync, constants, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync,
  rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from '../build.ts'

type Lines = Record<string, { command?: string; hooks?: { command: string }[] }[]>
const pluginJson = (name: string) => JSON.parse(readFileSync(new URL(`../plugin/plugins/vibesquad/${name}`, import.meta.url), 'utf8'))
const lineIn = (lines: Lines, event: string): string => lines[event][0].command ?? lines[event][0].hooks![0].command
/** The line that Claude Code runs for this event. */
export const claudeHooks = (event: string): { if?: string; command: string }[] => pluginJson('hooks/hooks.json').hooks[event].flatMap(({ hooks }: { hooks: object[] }) => hooks)
export const claudeLine = (event: string) => lineIn(pluginJson('hooks/hooks.json').hooks, event)
/** The line that Antigravity runs for this event. */
export const agyLine = (event: string) => lineIn(pluginJson('hooks.json').vibesquad, event)
export const hookLine = claudeLine('Stop')
export const HOOK_ANTIGRAVITY = agyLine('Stop')

const standIns = fileURLToPath(new URL('stand-ins/', import.meta.url))
const program = (path: string, text: string) => writeFileSync(path, text, { mode: 0o755 })
export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`

const folders: string[] = []
const made = new Set<string>()
export function temporaryFolder(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'vibesquad-')))
  folders.push(folder)
  made.add(folder)
  return folder
}
export function removeTemporaryFolders(): void {
  const all = folders.splice(0)
  // A program that is still running there would go on without its folder.
  if (all.length) for (const pid of runningIn(...all)) kill(pid)
  for (const folder of all) rmSync(folder, { recursive: true, force: true })
}
function kill(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL')
  } catch {
    // It ended by itself.
  }
}

/**
 * The programs with one of these folders, or something in it, in their command. They can get stopped, so it takes only
 * whole paths of folders that this run made: other programs on this computer have names like them.
 */
export function runningIn(...folders: string[]): number[] {
  for (const folder of folders) if (!made.has(folder)) throw new Error(`${folder} is not a folder that these tests made.`)
  const paths = folders.map((folder) => new RegExp(`(^|[\\s'"=:]|file://)${folder.replace(/[^\w/]/g, '\\$&')}(?=[/\\s'":;]|$)`))
  return execFileSync('ps', ['-xww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')
    .filter((line) => paths.some((path) => path.test(line))).map((line) => parseInt(line, 10))
}

/** A certificate that nobody trusts, with its key, in this folder. */
export function makeCertificate(folder: string, host: string) {
  const [certificate, privateKey] = ['cert.pem', 'key.pem'].map((name) => join(folder, name))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${host}`, '-keyout', privateKey, '-out', certificate],
    { stdio: 'ignore' })
  return { certificate, privateKey }
}

/** The folder a package of this version carries. */
export async function pack(version = '0.1.0'): Promise<string> {
  const folder = join(temporaryFolder(), 'dist')
  await build(folder, version)
  return folder
}

/** A node that says it has this version. With `works`, it can also run programs, after these lines of sh. */
export function fakeNode(path: string, version: string, works: boolean | string = false): string {
  mkdirSync(join(path, '..'), { recursive: true })
  const run = `${works === true ? '' : works}\nexec ${quote(process.execPath)} --import ${quote(pathToFileURL(join(standIns, 'preload.mjs')).href)} "$@"`
  program(path, `#!/bin/sh\n[ "$1" != -p ] || { printf '%s %s\\n' ${version} ${quote(path)}; exit 0; }\n[ "$1" != --version ] || { echo v${version}; exit 0; }\n${works ? run : 'exit 1'}\n`)
  return path
}

/** Settings of whoever runs the tests that would change what the helper or its launcher does. GitHub's computers have some. */
const THEIRS = /^(NVM|VOLTA|FNM|XDG|HOMEBREW|NODE|npm|VIBESQUAD|CLAUDE|GEMINI|ANTIGRAVITY|GIT|SSL|OPENSSL)_|^CLAUDECODE$|_proxy$/i

/** For calling the helper's code in the test's own process. Give it `vi.stubEnv`; `vi.unstubAllEnvs()` ends it. */
export function liveIn({ env, root }: Pick<Home, 'env' | 'root'>, stubEnv: (name: string, value: string | undefined) => unknown): void {
  for (const name of Object.keys(process.env)) if (THEIRS.test(name) && name !== 'NODE_ENV') stubEnv(name, undefined)
  for (const [name, value] of Object.entries(env)) stubEnv(name, value)
  checkStandIns(process.env, root)
}

/** Stops the test when one of these names would run the real program. */
export function checkStandIns(env: NodeJS.ProcessEnv, root: string): void {
  for (const name of ['HOME', 'VIBESQUAD_HOME', 'CLAUDE_CONFIG_DIR']) {
    const folder = env[name]
    if (folder !== undefined && !folder.startsWith(`${root}/`)) throw new Error(`${name} is not a temporary folder.`)
  }
  // Antigravity's folders are in ~/.gemini, and a setting like these could move them somewhere real.
  for (const [name, folder] of Object.entries(env)) {
    if (/^(GEMINI|ANTIGRAVITY)_/i.test(name) && folder?.startsWith('/') && !folder.startsWith(`${root}/`)) throw new Error(`${name} is not a temporary folder.`)
  }
  if (env.VIBESQUAD_KEY_STORE !== 'file') throw new Error('This test would use the real keychain.')
  for (const name of ['claude', 'agy', 'npm', 'open', 'xdg-open']) {
    const first = (env.PATH ?? '').split(delimiter).map((folder) => join(folder, name)).find(canRun)
    if (first && !first.startsWith(`${root}/`)) throw new Error(`This test would run the real ${name}.`)
  }
}

function canRun(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

type RunOptions = { extra?: NodeJS.ProcessEnv; cwd?: string; input?: string; answers?: [question: string, answer: string][] }
export type Call = { name: string; args: string[]; cwd: string; input: string; env: Record<string, string> }
export type Ran = { code: number | null; signal: string | null; stdout: string; stderr: string }

/** A project id, as the site makes them. */
export const projectId = (last: string) => `3f0a1c52-7b1e-4c6d-9a44-0000000000${last}`

/** Git, without what a hook that started the tests would tell it. */
export function git(...args: string[]): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  return execFileSync('git', args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] })
}

/** A temporary home, with an awkward name, where `claude`, `agy`, `npm` and `security` are stand-ins. */
export function makeHome() {
  const root = temporaryFolder()
  const home = join(root, `it's a "nice" $HOME`)
  const bin = join(root, 'bin')
  const withoutNode = join(root, 'without node')
  const standIn = join(root, 'stand-in')
  for (const folder of [home, bin, withoutNode, join(standIn, 'switches')]) mkdirSync(folder, { recursive: true })
  for (const name of ['claude', 'agy', 'npm', 'security', 'open', 'xdg-open']) {
    const text = readFileSync(join(standIns, `${name.replace('xdg-', '')}.cjs`), 'utf8').replace("'RECORD'", JSON.stringify(join(standIns, 'record.cjs')))
    for (const folder of [bin, withoutNode]) program(join(folder, name), `#!${process.execPath}\n${text}`)
  }
  // The desk gets only a small environment, so what the stand-ins need comes from here.
  const node = fakeNode(join(bin, 'node'), '22.20.0', `export STAND_IN=${quote(standIn)} STAND_IN_NODE=${quote(join(bin, 'node'))}
case "$2" in desk) env >"$STAND_IN/desk-environment" ;; esac
[ ! -e "$STAND_IN/switches/fast-clock" ] || export FAST_CLOCK=yes`)
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    PATH: [bin, '/usr/bin', '/bin'].join(delimiter),
    TMPDIR: process.env.TMPDIR,
    LANG: 'en_US.UTF-8',
    STAND_IN: standIn,
    STAND_IN_NODE: node,
    VIBESQUAD_KEY_STORE: 'file',
    VIBESQUAD_BROWSER: 'none',
    VIBESQUAD_WAIT: '0',
    // Nothing listens there, so a test that forgets its own server can't reach the live one.
    VIBESQUAD_API: 'http://127.0.0.1:9',
    npm_config_registry: 'http://127.0.0.1:9',
    npm_config_cache: join(root, 'npm-cache'),
  }
  const vibesquad = join(home, '.vibesquad')
  const agyHome = join(home, '.gemini')

  return {
    root, home, bin, node, env, vibesquad, agyHome,
    launcher: join(vibesquad, 'bin', 'vibesquad'),
    security: join(bin, 'security'),
    /** A PATH with the stand-ins and no Node. */
    pathWithoutNode: [withoutNode, '/usr/bin', '/bin'].join(delimiter),

    /** `answers` is what to type, each after the question that it answers has come up. */
    run(command: string, args: string[], { extra = {}, cwd = home, input = '', answers }: RunOptions = {}): Promise<Ran> {
      const all = { ...env, ...extra }
      checkStandIns(all, root)
      return new Promise((resolve, reject) => {
        const child = spawn(command, args, { env: all, cwd })
        let stdout = ''
        let stderr = ''
        const typing = [...answers ?? []]
        child.stdout.setEncoding('utf8').on('data', (text) => {
          stdout += text
          while (typing.length && stdout.includes(typing[0][0])) {
            child.stdin.write(typing.shift()![1])
            if (!typing.length) child.stdin.end()
          }
        })
        child.stderr.setEncoding('utf8').on('data', (text) => (stderr += text))
        child.stdin.on('error', () => {})
        if (!typing.length) child.stdin.end(input)
        child.on('error', reject)
        child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr }))
      })
    },
    /** Like `run`, in a terminal of its own, so what is typed too early waits there as it does for a person. */
    inTerminal(command: string, args: string[], options: RunOptions = {}): Promise<Ran> {
      const line = [command, ...args].map(quote).join(' ')
      // `cat`, because the Mac's `script` can't read from the kind of pipe that Node makes.
      return this.run('/bin/sh', ['-c', `cat | /usr/bin/script ${process.platform === 'darwin' ? `-q /dev/null ${line}` : `-qec ${quote(line)} /dev/null`}`], options)
    },
    /** Runs a packed copy, as `npx` would. */
    cli(folder: string, args: string[], options = {}): Promise<Ran> {
      return this.run(node, [join(folder, 'cli.mjs'), ...args], options)
    },
    /** Runs the installed one. */
    installed(args: string[], options = {}): Promise<Ran> {
      return this.run(this.launcher, args, options)
    },
    calls(name?: string): Call[] {
      const file = join(standIn, 'calls.jsonl')
      if (!existsSync(file)) return []
      const all: Call[] = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
      return name ? all.filter((call) => call.name === name) : all
    },
    /** What was changed in Claude Code, in order. */
    claudeChanges(): string[] {
      return this.calls('claude').filter(({ args }) => args[0] === 'plugin' && !args.includes('list'))
        .map(({ args }) => args.slice(1).join(' '))
    },
    /** What was changed in Antigravity, in order. */
    agyChanges(): string[] {
      return this.calls('agy').filter(({ args }) => args[0] === 'plugin' && args[1] !== 'list').map(({ args }) => args.slice(1).join(' '))
    },
    /** Antigravity's plugins, as `agy plugin list --json` shows them. */
    agyPlugins(): { name: string; enabled: boolean; version: string; source: string; path: string }[] {
      return JSON.parse(execFileSync(join(bin, 'agy'), ['plugin', 'list', '--json'], { env, encoding: 'utf8' }))
    },
    claudeLists(): { marketplaces: { name: string; path: string }[]; plugins: { id: string; version: string; enabled: boolean }[] } {
      const file = join(home, '.claude/plugins/lists.json')
      return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { marketplaces: [], plugins: [] }
    },
    set: (name: string, value = '') => writeFileSync(join(standIn, 'switches', name), value),
    setClaudeLists: (lists: object) => writeFileSync(join(home, '.claude/plugins/lists.json'), JSON.stringify(lists)),
    unset: (name: string) => rmSync(join(standIn, 'switches', name), { force: true }),
    deskEnvironment: () => readFileSync(join(standIn, 'desk-environment'), 'utf8'),
    log: () => (existsSync(join(vibesquad, 'log')) ? readFileSync(join(vibesquad, 'log'), 'utf8') : ''),
  }
}
export type Home = ReturnType<typeof makeHome>

// What a tool answers differs for each one, and the tests look at all of it.
export type Answer = any

/** An agent's end of the MCP connection, as little of it as the tests need. */
/** `startedBy` is the command line of the program that starts it. */
export function talkToMcp(place: Home, packed: string, { cwd, extra = {}, startedBy }: { cwd?: string; extra?: NodeJS.ProcessEnv; startedBy?: string[] }) {
  const env = { ...place.env, ...extra }
  checkStandIns(env, place.root)
  const command = [join(place.bin, 'node'), join(packed, 'cli.mjs'), 'mcp']
  // The shell stays, because it still has something to do after it.
  const child = startedBy ? spawn('/bin/sh', ['-c', `${command.map(quote).join(' ')}; exit $?`, ...startedBy], { cwd, env }) : spawn(command[0], command.slice(1), { cwd, env })
  const waiting = new Map<number, (answer: Answer) => void>()
  let all = ''
  let rest = ''
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    all += text
    const lines = (rest + text).split('\n')
    rest = lines.pop()!
    for (const line of lines) {
      const message = JSON.parse(line)
      waiting.get(message.id)?.(message)
      waiting.delete(message.id)
    }
  })
  child.stderr.setEncoding('utf8').on('data', (text: string) => (all += text))
  const ended = new Promise<number | null>((resolve) => child.on('close', resolve))
  let last = 0
  const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  const request = (method: string, params: object = {}): Promise<Answer> => new Promise((resolve) => {
    const id = ++last
    waiting.set(id, resolve)
    send({ id, method, params })
  })
  return {
    request,
    all: () => all,
    async open() {
      const { result } = await request('initialize', {
        protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'a test', version: '1' },
      })
      send({ method: 'notifications/initialized' })
      return result
    },
    async tool(name: string, args: object = {}): Promise<Answer> {
      const { result } = await request('tools/call', { name, arguments: args })
      return JSON.parse(result.content[0].text)
    },
    close() {
      child.stdin.end()
      return ended
    },
    /** The maker closes the agent's window. */
    kill() {
      child.kill('SIGKILL')
      return ended
    },
  }
}

/** The text of every file under a folder. Links are not followed. */
export function allFileTexts(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    const stat = lstatSync(path)
    return stat.isDirectory() ? allFileTexts(path) : stat.isFile() ? [readFileSync(path, 'utf8')] : []
  })
}

/** Every file, folder and link under a folder: its kind, its mode, and what is in it. */
export function listing(folder: string): Record<string, string> {
  const all: Record<string, string> = {}
  const add = (path: string) => {
    const stat = lstatSync(path)
    const mode = (stat.mode & 0o777).toString(8)
    const name = relative(folder, path)
    if (stat.isSymbolicLink()) all[name] = `link to ${readlinkSync(path)}`
    else if (stat.isDirectory()) {
      all[name] = `folder ${mode}`
      for (const inside of readdirSync(path)) add(join(path, inside))
    } else {
      all[name] = `file ${mode} ${stat.mtimeMs} ${createHash('sha256').update(readFileSync(path)).digest('hex')}`
    }
  }
  for (const name of readdirSync(folder)) add(join(folder, name))
  return all
}
