// `npm ci` without the internet: checks what the real one would, then puts an empty sharp in node_modules.
const { spawn } = require('node:child_process')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { args, record, setTo, stop } = require('RECORD')

record('npm')
if (setTo('npm-missing')) stop('spawn npm ENOENT')
if (args[0] !== 'ci') stop(`The stand-in does not know: ${args.join(' ')}`)
const wanted = JSON.parse(readFileSync('package.json', 'utf8')).dependencies
const locked = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages['']
if (JSON.stringify(wanted) !== JSON.stringify(locked.dependencies)) stop('package.json and the lock file are not in sync')
// A part of the real one that goes on by itself. The folder is in its name, so that a test can find it.
if (setTo('npm-has-children')) spawn('/bin/sh', ['-c', 'sleep 600; :', process.env.STAND_IN], { stdio: 'inherit' })
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(setTo('npm-takes') ?? 0))
// One at a time: in a folder that is gone, `recursive` tries forever on Node 22.
for (const folder of ['node_modules', 'node_modules/sharp']) mkdirSync(folder)
const failure = setTo('npm-fails')
if (failure) stop(failure)
writeFileSync('node_modules/sharp/package.json', JSON.stringify({ name: 'sharp', version: wanted.sharp, main: 'index.js' }))
writeFileSync('node_modules/sharp/index.js', setTo('sharp-broken') ? 'throw new Error("wrong kind of computer")' : '')
