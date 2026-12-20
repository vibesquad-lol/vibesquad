// Loaded into every Node the tests start. It says it is the stand-in Node, so nothing looks for the npm that came with the
// real one. STOP_AT=12 stops the helper at its own twelfth change to the disk: with STOP_HOW=full there is no room from
// then on, and with STOP_HOW=killed the program ends there, as if its window was closed. STOP_AT=never writes down what all
// the changes were. AT_A_TERMINAL=yes makes it ask, FAST_CLOCK=yes makes ten minutes pass in under a second, TODAY=2026-12-19
// moves the date, SLOW_DELETES=yes makes each delete take a moment, and NO_INTERNET=yes finds no address by its name.
import dns from 'node:dns'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'

process.execPath = process.env.STAND_IN_NODE
const { STOP_AT, STOP_HOW, STAND_IN, AT_A_TERMINAL, FAST_CLOCK, SLOW_DELETES, TODAY, NO_INTERNET } = process.env
if (AT_A_TERMINAL) process.stdin.isTTY = process.stdout.isTTY = true
if (FAST_CLOCK) {
  const { now } = Date
  const start = now()
  Date.now = () => start + (now() - start) * 1000
  const { setInterval } = globalThis
  globalThis.setInterval = (work, time, ...rest) => setInterval(work, time / 1000, ...rest)
}
if (TODAY) {
  const RealDate = Date
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [RealDate.now() - new RealDate().setHours(0, 0, 0, 0) + new RealDate(`${TODAY}T00:00`).getTime()]))
    }
  }
}
if (NO_INTERNET) {
  dns.lookup = (name, options, done) => (done ?? options)(Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' }))
  syncBuiltinESMExports()
}
if (SLOW_DELETES) {
  const { rmSync } = fs
  fs.rmSync = (...args) => {
    rmSync(...args)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
  }
  syncBuiltinESMExports()
}
const checksItself = process.argv.includes('--self')
if (STOP_AT && !checksItself && process.argv[1]?.endsWith('cli.mjs')) {
  const changes = []
  const { writeFileSync } = fs
  for (const name of ['chmodSync', 'copyFileSync', 'linkSync', 'mkdirSync', 'renameSync', 'rmSync', 'rmdirSync', 'symlinkSync', 'writeFileSync']) {
    const real = fs[name]
    fs[name] = (...args) => {
      changes.push(name)
      if (changes.length >= Number(STOP_AT)) {
        if (STOP_HOW === 'killed') process.kill(process.pid, 'SIGKILL')
        // Deleting still works on a full disk.
        if (!name.startsWith('rm')) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
      }
      return real(...args)
    }
  }
  syncBuiltinESMExports()
  if (STOP_AT === 'never') process.on('exit', () => writeFileSync(join(STAND_IN, 'changes.json'), JSON.stringify(changes)))
}
