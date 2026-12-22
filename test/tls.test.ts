import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createServer as createTlsServer } from 'node:tls'
import { afterAll, expect, test, vi } from 'vitest'
import { liveApi } from '../src/places.ts'
import { makeCertificate, makeHome, pack, removeTemporaryFolders } from './home.ts'

vi.setConfig({ testTimeout: 60_000 })
afterAll(removeTemporaryFolders)

test('a proxy that pretends to be vibesquad does not get the key, also when Node was told to trust everyone', async () => {
  const place = makeHome()
  const dist = await pack()
  const key = `vsk_${'a1-_'.repeat(10)}xyz`
  mkdirSync(join(place.vibesquad, 'keys'), { recursive: true, mode: 0o700 })
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '', { mode: 0o600 })
  writeFileSync(join(place.vibesquad, 'keys', new URL(liveApi).host), key, { mode: 0o600 })
  const { certificate, privateKey } = makeCertificate(place.root, new URL(liveApi).host)

  let heard = ''
  const pretender = createTlsServer({ cert: readFileSync(certificate), key: readFileSync(privateKey) }, (socket) => {
    socket.on('error', () => {}).on('data', (part) => {
      heard += part
      socket.end('HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 21\r\n\r\n{"disconnected":true}')
    })
  }).on('tlsClientError', () => {})
  const asked: string[] = []
  const proxy = createServer((socket) => {
    socket.on('error', () => {}).once('data', (part) => {
      asked.push(String(part).split('\r\n')[0])
      socket.write('HTTP/1.1 200 OK\r\n\r\n')
      pretender.emit('connection', socket)
    })
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => proxy.once('listening', resolve))
  const address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
  const ran = await place.cli(dist, ['uninstall', '--yes'], {
    extra: {
      VIBESQUAD_API: undefined, NO_INTERNET: 'yes', NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: address, https_proxy: address, NODE_TLS_REJECT_UNAUTHORIZED: '0',
    },
  })
  proxy.close()
  expect(asked).toEqual([`CONNECT ${new URL(liveApi).host}:443 HTTP/1.1`])
  expect(heard).toBe('')
  expect(ran.stdout).toContain('This computer on your account.')
})
