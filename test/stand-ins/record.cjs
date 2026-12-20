// What the stand-ins share. STAND_IN is a folder of the test's own: calls.jsonl is what was run, and a file in
// switches/ makes a stand-in misbehave.
const { appendFileSync, existsSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

const folder = process.env.STAND_IN
const args = process.argv.slice(2)

exports.args = args
exports.record = (name, input = '') =>
  appendFileSync(join(folder, 'calls.jsonl'), `${JSON.stringify({ name, pid: process.pid, args, cwd: process.cwd(), input, env: process.env })}\n`)
exports.setTo = (name) => {
  const path = join(folder, 'switches', name)
  return existsSync(path) ? readFileSync(path, 'utf8') || 'yes' : null
}
exports.stop = (message, code = 1) => {
  process.stderr.write(`${message}\n`)
  process.exit(code)
}
