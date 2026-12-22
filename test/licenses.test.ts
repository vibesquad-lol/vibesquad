import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, test, vi } from 'vitest'
import { buildPackage } from '../build.ts'
import { notices } from '../licenses.ts'
import { pack, removeTemporaryFolders, temporaryFolder } from './home.ts'

vi.setConfig({ testTimeout: 30_000 })
afterAll(removeTemporaryFolders)

test('the package carries the license of everything in its program, also of what those packages carry themselves', async () => {
  const text = readFileSync(join(await pack(), 'THIRD-PARTY-NOTICES'), 'utf8')
  for (const name of ['@modelcontextprotocol/server', '@modelcontextprotocol/core', '@opentelemetry/api', 'zod', 'ajv', 'ajv-formats', 'content-type', 'fast-deep-equal', 'fast-uri', 'json-schema-traverse']) {
    expect(text).toMatch(new RegExp(`^${name} \\d+\\.\\d+`, 'm'))
  }
  expect(text.match(/Apache License\s+Version 2\.0/g)!.length).toBeGreaterThanOrEqual(3)
  expect(text).toContain('Evgeny Poberezkin')
  expect(text).not.toContain('node_modules')
})

test('a package without a license text stops the build', () => {
  const folder = join(temporaryFolder(), 'node_modules/some-package')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'package.json'), '{"name":"some-package","version":"1.0.0"}')
  const file = join(folder, 'index.js')
  writeFileSync(file, 'export {}')
  expect(() => notices([file])).toThrow('some-package')
  writeFileSync(join(folder, 'LICENSE.md'), 'Do what you like.')
  expect(notices([file])).toContain('some-package 1.0.0\n\nDo what you like.')
  writeFileSync(file, '//#region ../node_modules/.pnpm/carried-along@2.0.0/node_modules/carried-along/index.js')
  expect(() => notices([file])).toThrow('carried-along')
})

test('the package has its own license next to its program, and says so', async () => {
  const folder = temporaryFolder()
  await buildPackage('0.1.0', folder)
  expect(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))).toMatchObject({ license: 'MIT' })
  // Published: nothing marks it private any more.
  expect(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))).not.toHaveProperty('private')
  expect(readFileSync(join(folder, 'LICENSE'), 'utf8')).toMatch(/^MIT License\n\nCopyright \(c\) 2026 Fixie Labs LLC\n/)
  const readme = readFileSync(join(folder, 'README.md'), 'utf8')
  // What the last lines of the README send people to.
  for (const name of ['LICENSE', 'dist/THIRD-PARTY-NOTICES', 'dist/assets/LICENSE_FONT', 'dist/assets/NOTICE']) {
    expect(readme).toContain(`\`${name}\``)
    expect(readFileSync(join(folder, name), 'utf8')).not.toBe('')
  }
  // Setup copies dist to a person's computer, so that says it too.
  expect(JSON.parse(readFileSync(join(folder, 'dist/package.json'), 'utf8')).license).toBe('MIT')
  expect(readFileSync(join(folder, 'dist/LICENSE'))).toEqual(readFileSync(join(folder, 'LICENSE')))
  expect(readFileSync(join(folder, 'dist/THIRD-PARTY-NOTICES'), 'utf8')).toContain('assets/NOTICE')
  const notice = readFileSync(join(folder, 'dist/assets/NOTICE'), 'utf8')
  for (const name of readdirSync(join(folder, 'dist/assets')).filter((name) => /\.(webp|svg|png|jpg|gif)$/.test(name))) expect(notice).toContain(name)
})
