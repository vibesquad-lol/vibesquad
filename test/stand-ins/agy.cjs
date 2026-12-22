// Keeps its plugins in ~/.gemini/config, and answers in the form that Antigravity's agy 1.6.1 did on 2026-12-20.
const { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { args, record, setTo, stop } = require('RECORD')

record('agy')
if (setTo('agy-broken')) stop('agy: command not found', 127)
if (args[0] === '--version') {
  console.log('1.6.1')
  process.exit(0)
}

const config = join(process.env.HOME, '.gemini', 'config')
const plugins = join(config, 'plugins')
const settingsFile = join(config, 'config.json')
const settings = () => (existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {})
const read = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null)
// A native plugin has plugin.json at its top. One that `agy plugin import claude` copied has Claude Code's.
const manifest = (folder) => read(join(folder, 'plugin.json')) ?? read(join(folder, '.claude-plugin/plugin.json'))
// The switch agy-imported says that `agy plugin import claude` made the plugin of that name. Installing it again replaces that copy.
const imported = (name) => [name, 'yes'].includes(setTo('agy-imported'))

const command = args.slice(0, 2).join(' ')
const name = args[2]
if (command !== 'plugin list' && setTo('agy-refuses')) stop('Error: that did not work')
switch (command) {
  case 'plugin list': {
    if (setTo('agy-lists-nothing')) stop('Error: unknown flag: --json')
    const enabled = settings().plugins ?? {}
    const all = (existsSync(plugins) ? readdirSync(plugins) : []).map((folder) => {
      const path = join(plugins, folder)
      const { name, version } = manifest(path) ?? {}
      const mcp = read(join(path, 'mcp_config.json'))
      const hooks = read(join(path, 'hooks.json'))
      return {
        name, enabled: enabled[name]?.enabled !== false, version, source: imported(name) ? 'claude-code' : 'antigravity', path,
        skills: existsSync(join(path, 'skills')) ? readdirSync(join(path, 'skills')) : [],
        mcpServers: Object.keys(mcp?.mcpServers ?? {}),
        hooks: Object.keys(hooks?.[name] ?? {}),
      }
    })
    console.log(JSON.stringify(all, null, 2))
    break
  }
  case 'plugin install': {
    if (!name || !statSync(name, { throwIfNoEntry: false })?.isDirectory()) stop(`Error: install target must be a directory: ${name}`)
    const { name: called } = manifest(name)
    const to = join(plugins, called)
    const replaced = existsSync(to)
    rmSync(to, { recursive: true, force: true })
    cpSync(resolve(name), to, { recursive: true })
    if (imported(called)) rmSync(join(process.env.STAND_IN, 'switches', 'agy-imported'))
    console.log(`Installed to ${to}${replaced ? ' (replaced existing installation)' : ''}`)
    break
  }
  case 'plugin uninstall': {
    const path = join(plugins, name ?? '')
    if (!name || !manifest(path)) stop(`Error: plugin "${name}" not found or invalid`)
    rmSync(path, { recursive: true, force: true })
    console.log(`Uninstalled ${name}`)
    break
  }
  // Only for the real-run script's tests. These words are the stand-in's own, not agy's.
  case 'plugin validate': {
    const folder = args.find((word, at) => at > 1 && !word.startsWith('-'))
    if (!folder || !read(join(folder, 'plugin.json'))) stop(`Error: no plugin.json in ${folder}`)
    console.log('The plugin is valid.')
    break
  }
  case 'plugin enable':
  case 'plugin disable': {
    const all = settings()
    all.plugins = { ...all.plugins, [name]: { ...all.plugins?.[name], enabled: args[1] === 'enable' } }
    mkdirSync(config, { recursive: true })
    writeFileSync(settingsFile, JSON.stringify(all, null, 2))
    break
  }
  default: stop(`The stand-in does not know: ${args.join(' ')}`)
}
