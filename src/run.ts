import { spawn, spawnSync } from 'node:child_process'
import { delimiter, isAbsolute } from 'node:path'
import type { Readable } from 'node:stream'

export type Answer = { ok: boolean; timedOut: boolean; code: number | null; stdout: string; output: string }

/**
 * The folders to look for programs in. `npx` and `npm run` put a project's own programs first, and a relative folder is
 * whatever folder this runs in, so a project could hand us its own `claude` or `git`. Those are left out.
 */
export function trustedPath(path = process.env.PATH ?? ''): string {
  const folders = path.split(delimiter).filter((folder) => isAbsolute(folder) && !`${folder}/`.includes('/node_modules/.bin/'))
  return folders.join(delimiter) || ['/usr/bin', '/bin'].join(delimiter)
}

export const childEnvironment = (): NodeJS.ProcessEnv => ({ ...process.env, PATH: trustedPath() })

/** For the desk, which outlives the agent that started it: what it needs, and nothing else that agent was given. */
export const deskEnvironment = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(childEnvironment()).filter(([name]) =>
  /^(PATH|HOME|USER|LOGNAME|LANG|LC_\w+|TZ|TMPDIR|VIBESQUAD_\w+|NODE_EXTRA_CA_CERTS|NODE_USE_SYSTEM_CA|NODE_USE_ENV_PROXY)$|^(https?|no)_proxy$/i.test(name)))

/** Runs another program and waits for it. It gets nothing to read, so it can't stop to ask a question. */
export function run(
  command: string, args: string[],
  { input = '', env = childEnvironment(), ...options }: { input?: string; env?: NodeJS.ProcessEnv; cwd?: string; timeout?: number } = {},
): Answer {
  const { status, stdout, stderr, error } = spawnSync(command, args, {
    encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, ...options, env, input,
  })
  return {
    ok: !error && status === 0,
    timedOut: (error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT',
    code: status,
    stdout: stdout ?? '',
    output: [stdout, stderr, error?.message].filter(Boolean).join('\n').trim(),
  }
}

// Stands between us and a program that can start others. It leads a group with all of them in it, and ends that group, with
// itself, when the program has ended or when its own input closes, which happens however we end. Only the keeper is sure
// that the group's number is still theirs, so it says how the program ended first, and stays until then.
const KEEPER = `
const [command, ...args] = process.argv.slice(1)
const end = () => process.kill(-process.pid, 'SIGKILL')
const ended = (code) => { try { require('node:fs').writeSync(3, String(code)) } finally { end() } }
process.stdin.on('end', end).on('error', end).resume()
require('node:child_process').spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'] })
  .on('error', ({ message }) => { console.error(message); ended(1) })
  .on('exit', (code) => ended(code ?? 1))
`

/** Like `run`, for a program that can have others working for it. When this ends or the time is up, they have all ended too. */
export function runWithAll(command: string, args: string[], { cwd, timeout, env = childEnvironment() }: { cwd: string; timeout: number; env?: NodeJS.ProcessEnv }): Promise<Answer> {
  return new Promise((resolve) => {
    const keeper = spawn(process.execPath, ['-e', KEEPER, '--', command, ...args], { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] })
    const outputs = [keeper.stdout!, keeper.stderr!, keeper.stdio[3] as Readable]
    const said = outputs.map(() => '')
    for (const [at, output] of outputs.entries()) output.setEncoding('utf8').on('data', (text) => (said[at] += text))
    let timedOut = false
    const timer = setTimeout(() => {
      // Once the keeper has ended, its number can be someone else's.
      if (keeper.exitCode !== null || keeper.signalCode !== null) return
      timedOut = true
      try {
        process.kill(-keeper.pid!, 'SIGKILL')
      } catch {
        // They ended just now, and we haven't heard of it yet. After this computer slept, that is usual.
      }
    }, timeout)
    const finish = (problem = '') => {
      const [stdout, stderr, ended] = said
      const code = ended ? Number(ended) : null
      // The program can have ended by itself before the limit did something.
      timedOut &&= !ended
      resolve({
        ok: code === 0, timedOut, code, stdout,
        output: [stdout, stderr, timedOut && `${command} ETIMEDOUT`, problem].filter(Boolean).join('\n').trim(),
      })
    }
    keeper.stdin!.on('error', () => {})
    keeper.on('error', ({ message }) => {
      clearTimeout(timer)
      finish(message)
    })
    keeper.on('exit', () => {
      clearTimeout(timer)
      // What the group said is all there by now. Something that left the group can hold the output open for as long as it likes.
      const enough = setTimeout(() => outputs.forEach((output) => output.destroy()), 1000)
      keeper.on('close', () => {
        clearTimeout(enough)
        finish()
      })
    })
  })
}
