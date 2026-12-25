// Where a clip was filmed, out of an MP4, MOV or WebM before it is sent. Everything is overwritten in place, so nothing in
// the file moves. An MP4 or MOV is made of boxes: four bytes of size, four letters, and what is in it. WebM is further down.
//
// These still hold their place after this, and `all` is false for them:
// - A file that is made of something else, or is broken.
// - A file whose index is over 64 MB (in fragments: any one of its indexes), or whose tracks beside the picture and the
//   sound come to over 64 MB together: what is over that.
// - A compressed index (`cmov`, QuickTime before 2000), and fragments that come before the main index.
// - A WebM with a track that is neither picture nor sound.
// - A file with a part of its index that can't be read to the end, or with a track that doesn't say what it is or where:
//   what could be read is emptied.
// And these, which it can't know about:
// - A place inside the picture or the sound itself, in empty space (`free`), or in a box we don't know, such as some
//   dashcams' `gps `.

type Read = (start: number, end: number) => Promise<Uint8Array>
export type Patch = { at: number; bytes: Uint8Array }
type Box = { kind: string; start: number; body: number; end: number }

/** An index is a few MB at most, for clips as short as ours. Also the most that is overwritten in other tracks. */
const indexMost = 64 * 1024 * 1024
/** Notes: the place, the device, the maker's own. No player needs any of them. */
const notes = ['udta', 'meta', 'uuid']
const parts = ['trak', 'mdia', 'minf', 'stbl', 'mvex', 'traf']
/** Drones and action cameras put the place in a track of its own, beside these. */
const seenOrHeard = ['vide', 'soun', 'auxv']

const letters = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4))

/** The box that starts here, or null. `b` has its first 16 bytes, if there are that many. */
function boxAt(b: Uint8Array, at: number, start: number, limit: number): Box | null {
  if (b.length < at + 8) return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let size = view.getUint32(at), head = 8
  if (size === 1) {
    if (b.length < at + 16) return null
    size = Number(view.getBigUint64(at + 8))
    head = 16
  } else if (size === 0) size = limit - start
  return size >= head && start + size <= limit ? { kind: letters(b, at + 4), start, body: start + head, end: start + size } : null
}

function boxesIn(b: Uint8Array, from: number, to: number): Box[] {
  const boxes: Box[] = []
  for (let box = boxAt(b, from, from, to); box; box = boxAt(b, box.end, box.end, to)) boxes.push(box)
  return boxes
}

/** True when there is something after them that isn't a box. QuickTime ends some with four zeros. */
const isCutShort = (b: Uint8Array, boxes: Box[], from: number, to: number) => b.subarray(boxes.at(-1)?.end ?? from, to).some((byte) => byte !== 0)

/** Becomes free space, which every player skips. `from` is where in the file its numbers are counted from. */
const blank = ({ start, body, end }: Box, from = 0): Patch[] =>
  [{ at: from + start + 4, bytes: new TextEncoder().encode('free') }, { at: from + body, bytes: new Uint8Array(end - body) }]

type Piece = { at: number; size: number }
/** `isShort`: there can be more that couldn't be read. What was found is emptied all the same. */
type Found = { found: Piece[]; isShort: boolean }

/** Where a track's own pieces are in the file, from its tables. */
function pieces(b: Uint8Array, table: Box): Found {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const inside = boxesIn(b, table.body, table.end)
  const find = (kind: string) => inside.find((box) => box.kind === kind)
  /** The numbers of a table with rows of `width` bytes, after `skip` more. */
  let isShort = isCutShort(b, inside, table.body, table.end)
  const rows = (box: Box, width: number, skip = 0) => {
    const has = box.end - box.body < 8 + skip ? 0 : view.getUint32(box.body + 4 + skip), fits = Math.max(0, Math.floor((box.end - box.body - 8 - skip) / width))
    if (has > fits || box.end - box.body < 8 + skip) isShort = true
    return Math.min(has, fits)
  }
  const sizes = find('stsz') ?? find('stz2'), groups = find('stsc'), places = find('stco') ?? find('co64')
  if (!sizes || !groups || !places || sizes.end - sizes.body < 12) return { found: [], isShort: true }
  // The short kind has 4, 8 or 16 bits for each, and never one size for all.
  const bits = sizes.kind === 'stz2' ? b[sizes.body + 7] : 32
  if (![4, 8, 16, 32].includes(bits)) return { found: [], isShort: true }
  // With one size for all, the table has no rows.
  const same = bits === 32 ? view.getUint32(sizes.body + 4) : 0, count = same ? 0 : rows(sizes, bits / 8, 4), groupCount = rows(groups, 12)
  const wide = places.kind === 'co64' ? 8 : 4
  const sizeOf = (sample: number) => {
    const at = sizes.body + 12 + Math.floor(sample * bits / 8)
    if (bits === 4) return sample % 2 ? b[at] & 15 : b[at] >> 4
    return bits === 8 ? b[at] : bits === 16 ? view.getUint16(at) : view.getUint32(at)
  }
  const found: Piece[] = []
  const chunks = rows(places, wide)
  if (chunks && !groupCount) isShort = true
  for (let chunk = 0, group = 0, sample = 0; chunk < chunks; chunk++) {
    while (group + 1 < groupCount && view.getUint32(groups.body + 8 + (group + 1) * 12) <= chunk + 1) group++
    const each = groupCount ? view.getUint32(groups.body + 8 + group * 12 + 4) : 0
    let size = same * each
    if (!same) for (let i = 0; i < each && sample < count; i++, sample++) size += sizeOf(sample)
    const at = places.body + 8 + chunk * wide
    found.push({ at: wide === 8 ? Number(view.getBigUint64(at)) : view.getUint32(at), size })
  }
  return { found, isShort }
}

/** What the main index says that the fragments need: the tracks to empty, and each one's usual size. */
type Tracks = { other: Set<number>; usual: Map<number, number> }

/** The same in a fragment, whose index starts at `start` in the file: the pieces of the tracks to empty. */
function piecesInFragment(b: Uint8Array, start: number, { other, usual }: Tracks): Found {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const found: Piece[] = []
  let isShort = false
  const moof = boxAt(b, 0, 0, b.length)
  // Without a place of its own, a track's pieces follow the last ones.
  let next = start
  for (const traf of moof ? boxesIn(b, moof.body, moof.end).filter(({ kind }) => kind === 'traf') : []) {
    const inside = boxesIn(b, traf.body, traf.end)
    const about = inside.find(({ kind }) => kind === 'tfhd')
    if (isCutShort(b, inside, traf.body, traf.end)) isShort = true
    if (!about || about.end - about.body < 8) {
      isShort = true
      continue
    }
    const flags = view.getUint32(about.body), track = view.getUint32(about.body + 4)
    let at = about.body + 8
    const own = (flag: number, width: number) => {
      if (!(flags & flag) || at + width > about.end) return undefined
      at += width
      return width === 8 ? Number(view.getBigUint64(at - 8)) : view.getUint32(at - 4)
    }
    const place = own(0x1, 8)
    own(0x2, 4)
    own(0x8, 4)
    const each = own(0x10, 4) ?? usual.get(track) ?? 0
    const base = place ?? (flags & 0x20000 ? start : next)
    next = base
    for (const run of inside.filter(({ kind }) => kind === 'trun')) {
      if (run.end - run.body < 8) {
        isShort = true
        continue
      }
      const has = view.getUint32(run.body), count = view.getUint32(run.body + 4)
      let row = run.body + 8
      if (has & 0x1 && row + 4 <= run.end) next = base + view.getInt32(row)
      row += (has & 0x1 ? 4 : 0) + (has & 0x4 ? 4 : 0)
      const width = [0x100, 0x200, 0x400, 0x800].filter((flag) => has & flag).length * 4
      let size = has & 0x200 ? 0 : each * count
      if ((has & 0x200 && row + width * count > run.end) || (other.has(track) && !(has & 0x200) && count && !each)) isShort = true
      if (has & 0x200) for (let i = 0; i < count && row + width <= run.end; i++, row += width) size += view.getUint32(row + (has & 0x100 ? 4 : 0))
      if (other.has(track)) found.push({ at: next, size })
      next += size
    }
  }
  return { found, isShort }
}

/** `b` is an index, the main one or a fragment's, which starts at `start` in the file. */
function insideIndex(b: Uint8Array, start: number, tracks: Tracks) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const hide: Patch[] = []
  let seconds: number | null = null
  const others: Piece[] = []
  let track = 0
  let isShort = false
  const look = (box: Box) => {
    const all = boxesIn(b, box.body, box.end)
    if (isCutShort(b, all, box.body, box.end)) isShort = true
    if (box.kind === 'trak' && !all.some(({ kind }) => kind === 'mdia')) isShort = true
    for (const inner of all) {
      if (inner.kind === 'cmov') isShort = true
      if (notes.includes(inner.kind)) hide.push(...blank(inner, start))
      else if (parts.includes(inner.kind)) {
        if (inner.kind === 'trak') track = 0
        look(inner)
      }
      else if (inner.kind === 'mvhd' && inner.end - inner.body >= 32) {
        const long = b[inner.body] === 1
        const scale = view.getUint32(inner.body + (long ? 20 : 12))
        const length = long ? Number(view.getBigUint64(inner.body + 24)) : view.getUint32(inner.body + 16)
        // All ones: not known.
        if (scale && length && length < (long ? 2 ** 63 : 2 ** 32 - 1)) seconds = length / scale
      } else if (inner.kind === 'tkhd' && inner.end - inner.body >= 24) track = view.getUint32(inner.body + (b[inner.body] === 1 ? 20 : 12))
      else if (inner.kind === 'trex' && inner.end - inner.body >= 20) tracks.usual.set(view.getUint32(inner.body + 4), view.getUint32(inner.body + 16))
    }
    if (box.kind !== 'mdia') return
    const inside = boxesIn(b, box.body, box.end)
    const about = inside.find(({ kind }) => kind === 'hdlr')
    // Without a word about what it is, it can be the place.
    if (!about || about.end - about.body < 12) return void (isShort = true)
    if (seenOrHeard.includes(letters(b, about.body + 8))) return
    // 0: it doesn't say which it is.
    if (track) tracks.other.add(track)
    else isShort = true
    const table = inside.filter(({ kind }) => kind === 'minf').flatMap((minf) => boxesIn(b, minf.body, minf.end)).find(({ kind }) => kind === 'stbl')
    if (!table) return void (isShort = true)
    const read = pieces(b, table)
    others.push(...read.found)
    isShort ||= read.isShort
  }
  const index = boxAt(b, 0, 0, b.length)
  if (index) look(index)
  if (index?.kind === 'moof') {
    const read = piecesInFragment(b, start, tracks)
    others.push(...read.found)
    isShort ||= read.isShort
  }
  return { hide, seconds, others, isShort }
}

/** The parts of a WebM that matter here, by their ids. */
const webm = { head: 0x1a45dfa3, segment: 0x18538067, cluster: 0x1f43b675, info: 0x1549a966, tracks: 0x1654ae6b, tags: 0x1254c367, attachments: 0x1941a469 }
type Element = { id: number; start: number; body: number; end: number; isOpen: boolean }
/** One whose size isn't known has its parts in a row, and each is looked at. A clip of three minutes has far fewer. */
const elementsMost = 50_000

/** The element that starts here, or null: an id and a size, whose first byte says how long each is. */
function elementAt(b: Uint8Array, at: number, start: number, limit: number): Element | null {
  const idLength = Math.clz32(b[at] ?? 0) - 23
  const sizeAt = at + idLength, sizeLength = Math.clz32(b[sizeAt] ?? 0) - 23
  if (idLength > 4 || sizeLength > 8 || sizeAt + sizeLength > b.length) return null
  let id = 0, size = b[sizeAt] & (0xff >> sizeLength), isOpen = size === 0xff >> sizeLength
  for (let i = at; i < sizeAt; i++) id = id * 256 + b[i]
  for (let i = sizeAt + 1; i < sizeAt + sizeLength; i++) {
    size = size * 256 + b[i]
    isOpen &&= b[i] === 0xff
  }
  const body = start + idLength + sizeLength
  const end = isOpen ? limit : body + size
  return end <= limit ? { id, start, body, end, isOpen } : null
}

function elementsIn(b: Uint8Array, from: number, to: number): Element[] {
  const elements: Element[] = []
  for (let one = elementAt(b, from, from, to); one && from < to; one = one.end < to ? elementAt(b, one.end, one.end, to) : null) elements.push(one)
  return elements
}

/** Becomes empty space of the same length, which every player skips. */
function empty({ start, end }: Element): Patch {
  const bytes = new Uint8Array(end - start)
  bytes[0] = 0xec
  if (bytes.length < 9) bytes[1] = 0x80 | (bytes.length - 2)
  else {
    new DataView(bytes.buffer).setBigUint64(1, BigInt(bytes.length - 9))
    bytes[1] = 1
  }
  return { at: start, bytes }
}

async function lookInsideWebm(fileSize: number, read: Read): Promise<Inside> {
  let seconds: number | null = null
  const hide: Patch[] = []
  let at = 0, all = true
  for (let count = 0; at < fileSize; count++) {
    const one = count < elementsMost ? elementAt(await read(at, Math.min(at + 16, fileSize)), 0, at, fileSize) : null
    if (!one) return { seconds, hide, all: false }
    const { id, start, body, end } = one
    // What is in these comes next, one after the other.
    if (id === webm.segment || (id === webm.cluster && one.isOpen)) {
      at = body
      continue
    }
    // Nothing else can be without a size.
    if (one.isOpen) return { seconds, hide, all: false }
    if ([webm.tags, webm.attachments, webm.info, webm.tracks].includes(id)) {
      if (end - start > indexMost) all = false
      else if (id === webm.tags || id === webm.attachments) hide.push(empty(one))
      else {
        const b = await read(body, end)
        const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
        const inside = elementsIn(b, 0, b.length)
        if ((inside.at(-1)?.end ?? 0) < b.length) all = false
        const number = (box?: Element) => box && b.subarray(box.body, box.end).reduce((sum, byte) => sum * 256 + byte, 0)
        if (id === webm.tracks) all &&= inside.filter(({ id }) => id === 0xae).every((track) => [1, 2].includes(number(elementsIn(b, track.body, track.end).find(({ id }) => id === 0x83)) ?? 0))
        else {
          const length = inside.find(({ id }) => id === 0x4489)
          const wide = length ? length.end - length.body : 0
          const ticks = wide === 4 ? view.getFloat32(length!.body) : wide === 8 ? view.getFloat64(length!.body) : 0
          const found = ticks * (number(inside.find(({ id }) => id === 0x2ad7b1)) ?? 1_000_000) / 1e9
          if (found > 0 && Number.isFinite(found)) seconds ??= found
        }
      }
    }
    at = end
  }
  return { seconds, hide, all }
}

/** `all`: everything that can say where it was filmed was found, as far as this can know. */
export type Inside = { seconds: number | null; hide: Patch[]; all: boolean }

/**
 * What to overwrite in a file of this size, and how long the clip is, if it says. Reads only the heads of the boxes and
 * the index. A file it can't read is left alone: this never stops a video, and what plays from Mux has no place in it.
 */
export async function lookInside(fileSize: number, read: Read): Promise<Inside> {
  const first = await read(0, Math.min(4, fileSize))
  if (first.length === 4 && new DataView(first.buffer, first.byteOffset).getUint32(0) === webm.head) return lookInsideWebm(fileSize, read)
  let seconds: number | null = null
  const hide: Patch[] = []
  const tracks: Tracks = { other: new Set(), usual: new Map() }
  let kept = indexMost
  let at = 0, all = true, hasIndex = false
  while (at + 8 <= fileSize) {
    const box = boxAt(await read(at, Math.min(at + 16, fileSize)), 0, at, fileSize)
    if (!box || (at === 0 && !/^(ftyp|moov|wide|mdat|free|skip|pnot)$/.test(box.kind))) return { seconds, hide, all: false }
    if (notes.includes(box.kind)) hide.push(...blank(box))
    else if (['moov', 'moof'].includes(box.kind) && box.end - box.start <= indexMost) {
      const index = insideIndex(await read(box.start, box.end), box.start, tracks)
      seconds ??= index.seconds
      hasIndex ||= box.kind === 'moov'
      if (index.isShort || !hasIndex) all = false
      hide.push(...index.hide)
      // These are counted from the start of the file already.
      for (const { at, size } of index.others) {
        if (!size) continue
        if (at < 0 || at + size > fileSize || size > kept) {
          all = false
          continue
        }
        kept -= size
        hide.push({ at, bytes: new Uint8Array(size) })
      }
    } else if (['moov', 'moof'].includes(box.kind)) all = false
    at = box.end
  }
  return { seconds, hide, all: all && hasIndex }
}
