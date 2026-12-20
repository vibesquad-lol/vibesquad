import { spawn } from 'node:child_process'
import { siteAddress } from './places.ts'
import { childEnvironment } from './run.ts'

const CONNECT = /^http:\/\/127\.0\.0\.1:\d+\/c\/[\w-]{43}$/

/** Opens a page of our own site, or a link to connect, in the maker's browser. False when there is no way to. */
export function openBrowser(address: string): Promise<boolean> {
  if (process.env.VIBESQUAD_BROWSER === 'none' || !(address.startsWith(`${siteAddress()}/`) || CONNECT.test(address))) return Promise.resolve(false)
  return new Promise((resolve) => {
    // On Linux it can stay for as long as the browser does.
    const child = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [address], {
      detached: true, stdio: 'ignore', env: childEnvironment(),
    })
    child.on('spawn', () => resolve(true)).on('error', () => resolve(false))
    child.unref()
  })
}
