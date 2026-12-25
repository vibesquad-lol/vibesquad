const webHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{0,58}[a-z0-9])\.?$/
const privateHost = /\.(?:localhost|local|internal|test)\.?$/

/** The same rule the server uses, but the server can't convert a host with other letters, and refuses it. */
export function cleanLink(text: string): string | null {
  const link = text.trim()
  if (/[\s\p{Cc}\\]/u.test(link)) return null

  const parts = /^(https?:\/\/)?([^/?#:@%]+)(?::([0-9]+))?([/?#].*)?$/i.exec(link)
  if (!parts) return null
  const [, scheme, typedHost, typedPort, tail = ''] = parts

  let host = typedHost.toLowerCase()
  if (!/^[a-z0-9.-]+$/i.test(typedHost)) {
    if (!URL.canParse(`https://${typedHost}`)) return null
    host = new URL(`https://${typedHost}`).hostname
  }
  if (!webHost.test(host) || privateHost.test(host)) return null

  const port = typedPort && Number(typedPort)
  if (port && port > 65535) return null
  // Where the browser goes by itself, now that every link is https.
  const usual = port === undefined || port === '' || port === 443 || (port === 80 && scheme?.toLowerCase() !== 'https://')

  return `https://${host}${usual ? '' : `:${port}`}${tail === '/' ? '' : tail}`
}

/** As long as the site keeps (posts_link in the database). */
const LINK_MAX = 2000

/** What the site would keep for this: the tidied address, '' for nothing typed, or null when it isn't an address. */
export function tidyLink(text: string): string | null {
  if (!text.trim()) return ''
  const link = cleanLink(text)
  return link && link.length <= LINK_MAX ? link : null
}
