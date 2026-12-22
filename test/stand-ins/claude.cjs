// Keeps its lists in ~/.claude/plugins, and answers in the form that Claude Code 2.1.353 does.
const { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { args, record, setTo, stop } = require('RECORD')

record('claude')
if (setTo('claude-broken')) stop('claude: command not found', 127)
// Started to talk to, and closed at once.
if (!args.length) process.exit(0)
if (args[0] === '--version') {
  console.log('2.1.353 (Claude Code)')
  process.exit(0)
}

const settings = join(process.env.HOME, '.claude', 'plugins')
const file = join(settings, 'lists.json')
const lists = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { marketplaces: [], plugins: [] }
const save = () => {
  mkdirSync(settings, { recursive: true })
  // In one step: a setup reads the lists while an uninstall changes them, and must never find half a file.
  writeFileSync(`${file}.${process.pid}`, JSON.stringify(lists))
  renameSync(`${file}.${process.pid}`, file)
}
const manifest = (path) => JSON.parse(readFileSync(path, 'utf8'))
const pluginFolder = () => {
  const market = lists.marketplaces.find(({ name }) => name === 'vibesquad')
  if (!market) stop('Marketplace vibesquad not found')
  return join(market.path, manifest(join(market.path, '.claude-plugin/marketplace.json')).plugins[0].source)
}
const copy = (enabled = true) => {
  const { version } = manifest(join(pluginFolder(), '.claude-plugin/plugin.json'))
  const installPath = join(settings, 'cache/vibesquad/vibesquad', version)
  cpSync(pluginFolder(), installPath, { recursive: true })
  return { id: 'vibesquad@vibesquad', version, scope: 'user', enabled, installPath, readFromFolder: pluginFolder() }
}
const take = (list, is) => {
  const at = list.findIndex(is)
  if (at < 0) stop('Not found')
  return list.splice(at, 1)[0]
}

const command = args.slice(1, args[1] === 'marketplace' ? 3 : 2).join(' ')
const last = args.at(-1)
const changes = !command.endsWith('list')
if (changes && setTo('claude-refuses')) stop('That did not work')
if (setTo('claude-refuses-to') === command) stop('That did not work')
// Says it did it, and didn't.
if (changes && setTo('claude-pretends')) process.exit(0)
if (!changes && setTo('claude-lists-nothing')) stop('unknown option --json')
switch (command) {
  case 'list': console.log(JSON.stringify(lists.plugins)); break
  case 'marketplace list': console.log(JSON.stringify(lists.marketplaces)); break
  case 'marketplace add': {
    const { name } = manifest(join(last, '.claude-plugin/marketplace.json'))
    lists.marketplaces.push({ name, source: 'directory', path: resolve(last), installLocation: resolve(last) })
    break
  }
  case 'marketplace update': pluginFolder(); break
  case 'marketplace remove':
    take(lists.marketplaces, ({ name }) => name === last)
    lists.plugins = lists.plugins.filter(({ id }) => !id.endsWith(`@${last}`))
    break
  case 'install': lists.plugins.push(copy()); break
  case 'update':
    lists.plugins.push(copy(take(lists.plugins, ({ id }) => id === last).enabled))
    break
  case 'uninstall': take(lists.plugins, ({ id }) => id === last); break
  default: stop(`The stand-in does not know: ${args.join(' ')}`)
}
if (changes) save()
