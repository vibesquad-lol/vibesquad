/**
 * What someone can type as a project's link, and what is kept, or null when it is refused. cleanLink and the server
 * give the same answer to every one of these.
 */
export const links: [typed: string, kept: string | null][] = [
  ['vibesquad.lol', 'https://vibesquad.lol'],
  ['www.vibesquad.lol/try?x=1', 'https://www.vibesquad.lol/try?x=1'],
  [' http://VibeSquad.LOL/ ', 'https://vibesquad.lol'],
  ['\t\u3000vibesquad.lol\u00a0', 'https://vibesquad.lol'],
  ['https://vibesquad.lol', 'https://vibesquad.lol'],
  ['HTTPS://VibeSquad.LOL/Try/../%2f?q=%2B#Top', 'https://vibesquad.lol/Try/../%2f?q=%2B#Top'],
  ['vibesquad.lol/?x=1#Top', 'https://vibesquad.lol/?x=1#Top'],
  ['vibesquad.lol?#', 'https://vibesquad.lol?#'],
  ['vibesquad.lol/@maya:1/Über', 'https://vibesquad.lol/@maya:1/Über'],
  ['vibesquad.lol.', 'https://vibesquad.lol.'],
  ['xn--bcher-kva.de/Über', 'https://xn--bcher-kva.de/Über'],
  ['XN--FSQU00A.xn--fiqs8s', 'https://xn--fsqu00a.xn--fiqs8s'],
  ['a'.repeat(63) + '.lol', 'https://' + 'a'.repeat(63) + '.lol'],

  ['http://vibesquad.lol:80/try', 'https://vibesquad.lol/try'],
  ['vibesquad.lol:80', 'https://vibesquad.lol'],
  ['https://vibesquad.lol:443/', 'https://vibesquad.lol'],
  ['vibesquad.lol:0443', 'https://vibesquad.lol'],
  ['https://vibesquad.lol:80', 'https://vibesquad.lol:80'],
  ['vibesquad.lol:8443', 'https://vibesquad.lol:8443'],
  ['http://vibesquad.lol:65535/?q=1', 'https://vibesquad.lol:65535/?q=1'],
  ['vibesquad.lol:', null],
  ['vibesquad.lol:web', null],
  ['vibesquad.lol:65536', null],
  ['vibesquad.lol:99999999999999999999', null],

  ['localhost', null],
  ['localhost:3000/try', null],
  ['https://localhost:80', null],
  ['x.localhost', null],
  ['x.LOCALHOST.', null],
  ['printer.local', null],
  ['wiki.internal:8080', null],
  ['shop.test/cart', null],
  ['127.0.0.1', null],
  ['https://127.0.0.1:8080/', null],
  ['0x7f.0x0.0x0.0x1', null],
  ['https://[::1]', null],

  ['vibesquad', null],
  ['vibesquad.', null],
  ['vibesquad.1', null],
  ['vibesquad.x', null],
  ['vibesquad.x1', null],
  ['vibesquad.xn--', null],
  ['vibesquad..lol', null],
  ['.vibesquad.lol', null],
  ['vibesquad.lol..', null],
  ['-vibesquad.lol', null],
  ['vibesquad-.lol', null],
  ['a_b.lol', null],
  ['a'.repeat(64) + '.lol', null],
  ['vibesquad%2elol', null],
  ['vibesquad.%6col', null],

  ['javascript:alert(1)', null],
  ['mailto:me@vibesquad.lol', null],
  ['ftp://vibesquad.lol', null],
  ['//vibesquad.lol', null],
  ['https:///vibesquad.lol', null],
  ['https:vibesquad.lol', null],
  ['https://https://vibesquad.lol', null],
  ['a@vibesquad.lol', null],
  ['https://@vibesquad.lol', null],
  ['https://a:b@vibesquad.lol', null],
  ['vibe squad.lol', null],
  ['vibesquad.lol/a b', null],
  ['vibesquad.lol/a\tb', null],
  ['vibesquad.lol/a\nb', null],
  ['vibesquad.lol/a\u00a0b', null],
  ['vibesquad.lol/a\u0085b', null],
  ['vibesquad.lol\\path', null],
]

/**
 * The one difference on purpose. cleanLink turns a host with other letters into its xn-- form, which is what the site
 * sends. The server has no such conversion, so it refuses the host.
 */
export const convertedLinks: [typed: string, kept: string][] = [
  ['bücher.de/Über', 'https://xn--bcher-kva.de/Über'],
  ['例子.中国', 'https://xn--fsqu00a.xn--fiqs8s'],
  ['vibesquad\uff0elol', 'https://vibesquad.lol'],
  ['vibe\u017fquad.lol', 'https://vibesquad.lol'],
  ['vibe\u00adsquad.lol', 'https://vibesquad.lol'],
  // The first letter is Cyrillic.
  ['\u0430pple.com', 'https://xn--pple-43d.com'],
]
