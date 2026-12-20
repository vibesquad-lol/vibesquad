import { expect, test, vi } from 'vitest'
import { findKeys, findPrivateThings, type PrivateThing } from './index.ts'

const examples = [
  ['key', 'sk-' + 'a'.repeat(32)],
  ...(['sk_live_', 'sk_test_', 'rk_live_', 'whsec_'] as const).map((prefix) =>
    ['key', prefix + 'a'.repeat(24)] as const),
  ['key', 'ghp_' + 'b'.repeat(36)],
  ['key', 'vsk_' + 'b-_'.repeat(14) + 'b'],
  ['key', 'AKIA' + 'C'.repeat(16)],
  ['key', 'sb_secret_' + 'd'.repeat(24)],
  ['key', ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiJ0ZXN0In0', 'Zml4dHVyZXNpZ25hdHVyZQ'].join('.')],
  ['key', '-----BEGIN PRIVATE KEY-----'],
  ['email', 'a@b.co'],
  ['private address', 'http://192.168.1.4:3000'],
  ['private address', 'http://mac.tailnet.ts.net'],
  ['home folder', ['','Users','maya','x'].join('/')],
] as const

test('finds private things in order at their original offsets', () => {
  let text = '🌱 '
  const expected: PrivateThing[] = examples.map(([kind, value]) => {
    const start = text.length + 1
    text += `(${value}), `
    return { kind, start, end: start + value.length }
  })
  expect(findPrivateThings(text)).toEqual(expected)
})

test('leaves ordinary text, mentions, and public URLs alone', () => {
  const text = 'localhost was down all day; v1.2.3; @maya; 10/10 would nap again; https://example.com; http://172.32.0.1; http://192.168.1.400'
  expect(findPrivateThings(text)).toEqual([])
})

test('a private URL with private things inside produces just one warning', () => {
  const url = 'http://localhost:8080/path?mail=a@b.co'
  expect(findPrivateThings(`See ${url}.`)).toEqual([{ kind: 'private address', start: 4, end: 4 + url.length }])
})

test('long strings of ordinary letters and dots do not match', () => {
  expect(findPrivateThings('a.'.repeat(100_000))).toEqual([])
  expect(findPrivateThings(`https://example.com/${'.'.repeat(100_000)}a`)).toEqual([])
  for (const part of ['a', 'a-', 'a_', 'secret ', 'password:', 'token = ', '--token ', 'a://', 'a://b:', 'a:', 'token:', 'bearer ', '://:', 'eyJa.', 'SG.', 'https://hooks.slack.com/services/']) {
    findPrivateThings(part.repeat(200_000 / part.length))
  }
})

// Made up, and put together here so that nobody's search for leaked keys stops at this file.
const made = ['hunter2', 'hunter2'].join('')
const key = ['abcd1234', 'efgh5678'].join('')

test.each([
  `DB_PASSWORD=${made}`, `OPENAI_API_KEY=${key}`, `MY_API_KEY=${key}`, `STRIPE_SECRET=${key}`, `SECRET_KEY=${key}`, `db_password: ${made}`,
  `dbPassword = "${made}"`, `SUPABASE_SERVICE_TOKEN=${key}`, `aws_secret_access_key = ${key}/${key}+x`, `export JWT_SECRET='${key}'`,
  `SECRET_KEY_BASE=${key}`, `API_KEY_PROD=${key}`, `SUPABASE_SERVICE_ROLE_KEY="${key}"`, `"clientSecret": "${key}"`, `config['password'] = '${made}'`,
  `PGPASSWORD=${made}`, `DB_PASS=${made}`, 'SESSION_SECRET=correcthorsebattery', 'ADMIN_PASSWORD=sesamesesame', `authToken := "${key}"`,
  `--api-key ${key}`, `--password=${made}`, `my password: ${made}`, 'password: correct-horse-battery', `API key: ${key}`, `the token = ${key}`,
  `redis://:${made}@cache.example.com:6379`, `postgres://maya:${made}@db.example.com/plants`, `Authorization: Bearer ${key}${key}`,
  `https://hooks.slack.com/services/T0000/B0000/${key}${key}`, `https://discord.com/api/webhooks/123456789/${key}${key}`,
  `SG.${key}${key}.${key}${key}`, '-----BEGIN PGP PRIVATE KEY BLOCK-----', `github_pat_${key.repeat(4)}`, `npm_${key.repeat(3)}`,
  `http://localhost:3000/?token=${key}`, `note: DB_PASSWORD=${made}`,
  'DB_PASSWORD=$ecretPass99', 'DB_PASSWORD=%hunter2hunter2', 'DB_PASSWORD=<3hunter2hunter2', 'DB_PASSWORD={hunter2hunter2', 'DB_PASSWORD=[hunter2hunter2',
  'DB_PASSWORD=(hunter2)hunter2', 'DB_PASSWORD=${A}hunter2hunter2', 'DB_PASSWORD=$ECRET-hunter2',
  'DB_PASSWORD=$P4SSW0RD!x9', 'DB_PASSWORD=$UMMER.2024hunter2', 'DB_PASSWORD=(hunter2).hunter2', 'DB_PASSWORD=$SECRET,hunter2hunter2',
])('finds the key in %s', (line) => {
  for (const text of [line, `I put this in my .env file:\n${line}\nand then it worked.`]) {
    const [found] = findKeys(text)
    expect(found).toMatchObject({ kind: 'key' })
    expect(text.slice(found.start, found.end)).toMatch(/hunter2@?$|5678|battery|sesame|BLOCK|x$|99$|x9$/)
  }
  expect(findPrivateThings(line)).toHaveLength(1)
})

test.each([
  'The secret: more water.', 'Password reset works now', 'It costs 3 tokens = one post', 'My secret: well-watered soil', 'The secret: patience!',
  'Forgot your password? Now it emails you.', 'New: password: required, at last', 'A token: everyone gets one.', 'Secret: 3-ingredient pancakes',
  'max_tokens = 4096000', 'totalTokens: 12345678', 'apiKey: process.env.API_KEY', 'DB_PASSWORD=$DB_PASSWORD', 'DB_PASSWORD=${DB_PASSWORD}', 'DB_PASSWORD=%DB_PASSWORD%', 'DB_PASSWORD=<your password 1>',
  'DB_PASSWORD={{ db.password1 }}', 'DB_PASSWORD=${{ secrets.DB_PASSWORD1 }}', 'DB_PASSWORD=[password1 here]', 'DB_PASSWORD=(password1 here)', 'DB_PASSWORD=$(pass show db1)',
  'OPENAI_API_KEY=your_key_here',
  'password: z.string().min(8)', 'TOKEN_LIMIT=10000000', 'const token = getToken(user)', 'The key = patience and water', 'Keyboard: mechanical2000',
  'const password = req.body.password', 'The bearer of bad news 2026-12-20', 'API_KEY=<your-key>', 'sessionToken: string', 'See https://example.com:8080/@maya',
])('leaves “%s” alone', (sentence) => {
  expect(findPrivateThings(sentence)).toEqual([])
})

test('finds private URLs when URL.parse is unavailable', () => {
  const parse = vi.spyOn(URL, 'parse').mockImplementation(() => {
    throw new Error('URL.parse is unavailable')
  })
  try {
    const url = 'http://localhost:8080/path'
    expect(findPrivateThings(url)).toEqual([{ kind: 'private address', start: 0, end: url.length }])
  } finally {
    parse.mockRestore()
  }
})
