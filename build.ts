import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as bundle } from 'esbuild'
import { notices } from './licenses.ts'

const helper = fileURLToPath(new URL('.', import.meta.url))
/** The folder with node_modules in it. Paths in the program and in a build's notes are from there. */
const root = dirname(fileURLToPath(new URL('./node_modules/', import.meta.url)))
const fonts = './node_modules/@expo-google-fonts/bricolage-grotesque'
/** What the pages on a person's computer are drawn with, from this folder. They load nothing from anywhere else. */
export const assets = {
  './site/src/stage/stage.css': 'stage.css',
  './site/assets/crew/crab.webp': 'crab.webp',
  './site/assets/crew/apple.webp': 'apple.webp',
  './docs/brand/logo/mark-white.svg': 'mark.svg',
  './docs/brand/logo/app-icon.svg': 'icon.svg',
  [`${fonts}/500Medium/BricolageGrotesque_500Medium.ttf`]: 'medium.ttf',
  [`${fonts}/700Bold/BricolageGrotesque_700Bold.ttf`]: 'bold.ttf',
  [`${fonts}/800ExtraBold/BricolageGrotesque_800ExtraBold.ttf`]: 'heavy.ttf',
  [`${fonts}/LICENSE_FONT`]: 'LICENSE_FONT',
  'licenses/our-pictures.txt': 'NOTICE',
}
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const write = (path: string, value: object) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)

/**
 * Makes the folder that the package carries, and that setup copies to a person's computer as it is. Its package.json and
 * lock file are only for the one package it installs there. The program is left readable, so people can see what it does.
 */
export async function build(out = join(helper, 'dist'), version?: string): Promise<void> {
  const { name, license, engines, dependencies, version: current } = read(join(helper, 'package.json'))
  rmSync(out, { recursive: true, force: true })
  const program = {
    entryPoints: { cli: join(helper, 'src/cli.ts'), hook: join(helper, 'src/hook-program.ts') }, outdir: out, outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node' as const, format: 'esm' as const,
    // Older than what it needs, so setup can still start on an old Node and say so.
    target: 'node16', external: Object.keys(dependencies), logLevel: 'warning' as const,
    absWorkingDir: root,
  }
  const { metafile } = await bundle({ ...program, metafile: true })
  const used = Object.values(metafile.outputs).flatMap(({ inputs }) => Object.entries(inputs)).filter(([, { bytesInOutput }]) => bytesInOutput)
  writeFileSync(join(out, 'THIRD-PARTY-NOTICES'), notices(used.map(([path]) => join(root, path))))
  chmodSync(join(out, 'cli.mjs'), 0o755)
  copyFileSync(join(helper, 'launcher.sh'), join(out, 'launcher.sh'))
  // The lock that setup installs sharp with, in ~/.vibesquad. It changes whenever `dependencies` in package.json does.
  copyFileSync(join(helper, 'installed-lock.json'), join(out, 'package-lock.json'))
  write(join(out, 'package.json'), { name, version: version ?? current, private: true, license, type: 'module', engines, dependencies })
  copyFileSync(join(helper, 'LICENSE'), join(out, 'LICENSE'))
  cpSync(join(helper, 'plugin'), join(out, 'plugin'), { recursive: true })
  for (const [from, to] of Object.entries(assets)) cpSync(new URL(from, import.meta.url), join(out, 'assets', to), { recursive: true })
  // Claude Code's and Antigravity's.
  for (const name of ['.claude-plugin/plugin.json', 'plugin.json']) {
    const manifest = join(out, 'plugin/plugins/vibesquad', name)
    write(manifest, { ...read(manifest), version: version ?? current })
  }
  // Without the paths and comments that a readable program has, so the same code gives the same stamp in any folder.
  const { outputFiles } = await bundle({ ...program, minify: true, legalComments: 'none', write: false })
  const stamp = stampOf(out, outputFiles.map(({ text }) => text).join('\n'))
  // On a reload, Claude Code keeps a tools' program that is running when its settings are the same as before. This makes them
  // differ for each build, so the new one starts.
  for (const name of ['.mcp.json', 'mcp_config.json']) {
    const config = join(out, 'plugin/plugins/vibesquad', name)
    const { mcpServers: { vibesquad } } = read(config)
    write(config, { mcpServers: { vibesquad: { ...vibesquad, env: { ...vibesquad.env, VIBESQUAD_BUILD: stamp } } } })
  }
}

/** Says which build this is: the same for the same files, and different when any of them is. `program` is what the .mjs files do. */
export function stampOf(out: string, program: string): string {
  const hash = createHash('sha256').update(program)
  for (const name of (readdirSync(out, { recursive: true }) as string[]).sort()) {
    if (name.endsWith('.mjs') || !statSync(join(out, name)).isFile()) continue
    hash.update(`\0${name}\0`).update(readFileSync(join(out, name)))
  }
  return hash.digest('hex').slice(0, 16)
}

/** The whole package as another version, in a folder of its own, for trying an update without changing a file here. */
export async function buildPackage(version: string, folder: string): Promise<void> {
  const { scripts: _scripts, devDependencies: _devDependencies, ...carried } = read(join(helper, 'package.json'))
  await build(join(folder, 'dist'), version)
  write(join(folder, 'package.json'), { ...carried, version })
  for (const name of ['README.md', 'LICENSE']) copyFileSync(join(helper, name), join(folder, name))
}

// node build.ts                  makes dist/
// node build.ts 0.2.0 <folder>   makes a folder to run `npm pack` on, as that version
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, folder] = process.argv.slice(2)
  if (version && !folder) throw new Error('Say which folder to make it in: node build.ts 0.2.0 <folder>')
  await (version ? buildPackage(version, folder) : build())
}
