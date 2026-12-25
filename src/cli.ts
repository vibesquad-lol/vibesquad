#!/usr/bin/env node
import { homedir } from 'node:os'
import { createInterface } from 'node:readline'
import { setImmediate, setTimeout } from 'node:timers/promises'
import type { AgentId } from './agents.ts'
import { isToolCommand, toolCommand } from './commands.ts'
import { connectNow, waitForConnect } from './connect-now.ts'
import { FOLLOWS } from './desk.ts'
import { runDesk } from './desk-server.ts'
import { installedVersion } from './folder.ts'
import { explain, setup, type Talk } from './install.ts'
import { log } from './log.ts'
import { allowDrafts, askEachTime, describeDrafts, draftsOf } from './permissions.ts'
import { here, runsFromInstalledCopy, versionIn } from './places.ts'
import { checkSelf, status } from './status.ts'
import { uninstall } from './uninstall.ts'

const HELP = `vibesquad helps Claude Code and Antigravity write short posts for your friends about what you build.

  vibesquad setup              Add vibesquad to Claude Code and Antigravity, or update it
  vibesquad setup antigravity  Add it to one agent only
  vibesquad status             See what is set up
  vibesquad connect            Connect this computer to your vibesquad account
  vibesquad drafts allow       Let your agents write private drafts without asking
  vibesquad drafts ask         Have them ask each time again
  vibesquad uninstall          Take it off this computer

To write a post from here, without your agent's tools:

  vibesquad project       Make a project of the folder you're in
  vibesquad draft         Write a private draft
  vibesquad submit        Open the draft in the browser, to post it
  vibesquad scan          List the projects in a folder, to find something to post

  --yes    Don't ask first
  --json   Answer in JSON, for programs`

// `vibesquad status | head -1` stops reading early. What was started still has to be finished, so this only stays quiet.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE') throw error
  })
}

const args = process.argv.slice(2)
const named = args[0] !== undefined && !args[0].startsWith('-')
const rest = args.slice(named ? 1 : 0)
const flags = rest.filter((word) => word.startsWith('-'))
const json = flags.includes('--json')
const yes = flags.includes('--yes')

const print = (text: string) => void process.stdout.write(`${text}\n`)

/** Throws away what was typed before there was a question to answer. Returns false when nobody can or wants to answer one. */
async function forgetTyped(): Promise<boolean> {
  const { stdin } = process
  if (stdin.readableEnded) return false
  // Only a real terminal has this, and in it half a line can be read too.
  if (!stdin.setRawMode) return true
  let isQuiet = false
  let wantsToStop = false
  const hear = (typed: Buffer) => {
    isQuiet = false
    wantsToStop ||= typed.includes('\x03')
  }
  stdin.setRawMode(true)
  stdin.on('data', hear).resume()
  while (!isQuiet && !stdin.readableEnded) {
    isQuiet = true
    await setTimeout(50)
    // A timer can be first when this computer is busy. What is waiting has been read after this.
    await setImmediate()
  }
  stdin.off('data', hear)
  if (!wantsToStop && !stdin.readableEnded) return true
  stdin.setRawMode(false)
  stdin.pause()
  return false
}

async function ask(question: string, otherwise: boolean): Promise<boolean | null> {
  if (!(await forgetTyped())) return null
  const lines = createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((resolve) => {
    // Ctrl+C and Ctrl+D close it without an answer: the person wants to stop.
    lines.on('close', () => resolve(null))
    lines.question(`${question} ${otherwise ? '[Y/n]' : '[y/N]'} `, (answer) => {
      resolve(answer.trim() ? /^y(es)?$/i.test(answer.trim()) : otherwise)
      lines.close()
    })
  })
}

/** Waits for something to be done, while the person can still stop it with Ctrl+C. */
async function wait(isDone: () => boolean, limitMs: number): Promise<'done' | 'skipped' | 'late'> {
  const { stdin } = process
  const until = Date.now() + limitMs
  let isSkipped = false
  const skip = () => { isSkipped = true }
  const hear = (typed: Buffer) => { isSkipped ||= typed.includes('\x03') }
  process.on('SIGINT', skip)
  // In a real terminal Ctrl+C comes as what was typed, so it stops only this and not npx too.
  stdin.setRawMode?.(true)
  stdin.on('data', hear).on('end', skip).resume()
  try {
    for (;;) {
      if (isDone()) return 'done'
      if (isSkipped || stdin.readableEnded) return 'skipped'
      if (Date.now() > until) return 'late'
      await setTimeout(500)
    }
  } finally {
    process.off('SIGINT', skip)
    stdin.off('data', hear).off('end', skip)
    stdin.setRawMode?.(false)
    stdin.pause()
  }
}

const atATerminal = Boolean(process.stdin.isTTY && process.stdout.isTTY)
const canAsk = atATerminal && !yes && !json
const talk: Talk = { say: json ? () => {} : print, ask: canAsk ? ask : undefined, wait: canAsk ? wait : undefined, isPerson: atATerminal && !json }

/** Prints the answer for a program, and returns what to exit with. */
function finish(reply: { ok: boolean } | null): number {
  if (!reply) talk.say('\nNothing was changed.')
  else if (json) print(JSON.stringify(reply))
  return !reply || reply.ok ? 0 : 1
}

async function main(command: string): Promise<number> {
  switch (command) {
    // The launcher has a faster program for this. Anything else that asks gets no answer.
    case 'hook':
      return 0
    case 'setup':
      return finish(await setup(talk, rest.find((word) => !word.startsWith('-')) as AgentId | undefined))
    case 'uninstall': {
      if (yes || talk.ask) return finish(await uninstall(talk))
      const next = 'This deletes everything vibesquad saved on this computer. To go ahead, run it again with --yes.'
      talk.say(next)
      return finish({ ok: false, left: [], next } as { ok: boolean })
    }
    case 'connect': {
      if (flags.includes('--wait')) {
        const waited = await waitForConnect()
        print(json ? JSON.stringify(waited) : waited.next)
        return waited.state === 'late' ? 1 : 0
      }
      const connecting = await connectNow(talk)
      // What it said while it waited ends with this already.
      if (connecting.state !== 'connected' && connecting.state !== 'late') talk.say(connecting.next)
      if (json) print(JSON.stringify(connecting))
      return 0
    }
    case 'status': {
      if (!flags.includes('--self')) return finish(status(talk))
      const self = await checkSelf()
      talk.say(`vibesquad ${self.version} runs.`)
      return finish(self)
    }
    case 'drafts': {
      const only = rest.find((word) => word === 'claude' || word === 'antigravity') as AgentId | undefined
      const next = await (rest.includes('allow') ? allowDrafts(only && [only]) : askEachTime())
      talk.say(next)
      return finish({ ok: true, drafts: draftsOf(describeDrafts()), next } as { ok: boolean })
    }
    case 'version':
      print(versionIn(here()) ?? 'unknown')
      return 0
    case 'help':
      print(HELP)
      return 0
  }
  return refuse(command)
}

function refuse(word: string): number {
  print(`vibesquad doesn't know "${word}".\n\n${HELP}`)
  return 2
}

function commandToRun(): string {
  if (args[0] === 'hook') return 'hook'
  if (flags.includes('--help') || flags.includes('-h')) return 'help'
  if (flags.includes('--version')) return 'version'
  // `npx vibesquad.lol` is another copy than the one that is set up, and has to be able to update that one.
  return named ? args[0] : installedVersion() && runsFromInstalledCopy() ? 'status' : 'setup'
}

async function start(): Promise<number> {
  // Setup can start on an old Node and find a newer one. The installed copy is the launcher's to start, and for a hook the
  // launcher takes this as a sign to look for another Node.
  if (Number(process.versions.node.split('.')[0]) < 22 && runsFromInstalledCopy()) {
    console.error('vibesquad needs Node 22 or newer.')
    return 1
  }
  let command = 'setup'
  try {
    // These have words of their own after them.
    if (isToolCommand(args[0])) return await toolCommand(args, print)
    if (args[0] === 'mcp') {
      (await import('./mcp.ts')).serveTools()
      return 0
    }
    if (args[0] === 'desk') {
      await runDesk(args[1] ?? '', args[2] === FOLLOWS)
      return 0
    }
    command = commandToRun()
    // Also a second command: only one thing happens at a time, and never by accident.
    const words = rest.filter((word) => !word.startsWith('-'))
    const which = ['drafts', 'setup'].includes(command) ? words[0] : undefined
    const isAgent = (word?: string) => word === 'claude' || word === 'antigravity'
    if (command === 'drafts' && which !== 'allow' && which !== 'ask') return refuse(`drafts ${which ?? ''}`.trim())
    if (command === 'setup' && which !== undefined && !isAgent(which)) return refuse(which)
    // `drafts allow claude` is for one agent only.
    const agentToo = command === 'drafts' && which === 'allow' && isAgent(words[1]) ? words[1] : undefined
    const allowed = ['--yes', '--json', '--self', '--help', '-h', '--version', ...(command === 'connect' ? ['--wait'] : [])]
    const extra = rest.find((word) => word !== which && word !== agentToo && !allowed.includes(word))
    if (command !== 'hook' && extra !== undefined) return refuse(extra)
    // The folder this was started from can be one that it deletes.
    if (command === 'setup' || command === 'uninstall') process.chdir(homedir())
    return await main(command)
  } catch (error) {
    const { message, needs, detail } = explain(error)
    if (detail) log(command, detail)
    if (!json) console.error(message)
    else if (command === 'setup') print(JSON.stringify({ ok: false, installed: [], needs, next: message, guide: '' }))
    else print(JSON.stringify({ ok: false, next: message }))
    return 1
  }
}

process.exitCode = await start()
