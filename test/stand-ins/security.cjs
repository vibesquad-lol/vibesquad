// The Mac's keychain, as a file in the test's own folder. Like the real one, `security -i` exits 0 when it fails.
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { args, record, setTo, stop } = require('RECORD')

const input = args[0] === '-i' ? readFileSync(0, 'utf8') : ''
record('security', input)
const file = join(process.env.STAND_IN, 'keychain.json')
let items = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []

const [command, ...rest] = input ? input.trim().split(' ') : args
const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined)
const matches = (item) =>
  ['-s', '-a'].every((name) => option(name) === undefined || item[name] === option(name))
const found = items.find(matches)

if (setTo('keychain-locked')) stop('security: User interaction is not allowed.', 36)
if (command === 'add-generic-password') {
  if (!setTo('keychain-refuses')) {
    items = items.filter((item) => !matches(item))
    items.push({ '-s': option('-s'), '-a': option('-a'), key: option('-w') })
  }
} else if (!found) stop('security: The specified item could not be found in the keychain.', 44)
else if (command === 'find-generic-password') console.log(found.key)
else if (command === 'delete-generic-password') items.splice(items.indexOf(found), 1)
else stop(`The stand-in does not know: ${command}`)
writeFileSync(file, JSON.stringify(items))
