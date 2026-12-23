export const pictureTypes = ['image/webp', 'image/png', 'image/jpeg', 'image/gif'] as const
export type PictureType = (typeof pictureTypes)[number]
export const pictureByteLimit = 10 * 1024 * 1024

/** The longest side of the file every screen shows, and of the one a large screen can load as well. */
export const pictureSide = 2000
export const fullPictureSide = 5120
/** Where the second, full-size file is stored. */
export const fullPath = (path: string) => `${path}-full`

type Size = { width: number; height: number }

/** Whether `full` can be a bigger copy of `small`: same shape, bigger, and at most fullPictureSide. */
export function isFullOf(small: Size, full: Size): boolean {
  const long = Math.max(small.width, small.height), fullLong = Math.max(full.width, full.height)
  const turned = (small.width - small.height) * (full.width - full.height) < 0
  // The short side shows rounding most, up to a pixel in the smaller file.
  const short = Math.min(full.width, full.height) * long / fullLong
  return !turned && fullLong > long && fullLong <= fullPictureSide && Math.abs(short - Math.min(small.width, small.height)) <= 1
}

type Cleanup = {
  remove(start: number, end: number): void
  position(offset: number): number
  resize(offset: number, size: number): void
}

type Picture = { width: number; height: number; animated: boolean; hasPrivateData: boolean }

function dimensions(width: number, height: number) {
  return width > 0 && height > 0 && width <= 12000 && height <= 12000 && width * height <= 50_000_000
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ ((i & 1) ? 0xedb88320 : 0)
  return i
})

function png(b: Uint8Array, view: DataView, cleanup?: Cleanup): Picture | null {
  let width = 0, height = 0, frames = 0, frameControls = 0, sequence = 0
  let image = false, imageEnded = false, nextFrame = false, frameData = false, hasPrivateData = false
  for (let i = 8; i + 12 <= b.length;) {
    const size = view.getUint32(i)
    const start = i + 8
    const end = start + size
    if (end + 4 > b.length) return null
    const kind = tag(b, i + 4)
    let crc = 0xffffffff
    for (let j = i + 4; j < end; j++) crc = (crc >>> 8) ^ crcTable[(crc ^ b[j]) & 255]
    if ((~crc >>> 0) !== view.getUint32(end)) return null

    if (image && kind !== 'IDAT') imageEnded = true
    if (i === 8) {
      if (kind !== 'IHDR' || size !== 13) return null
      width = view.getUint32(start)
      height = view.getUint32(start + 4)
      const depths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] }
      if (!dimensions(width, height) || !depths[b[start + 9]]?.includes(b[start + 8]) ||
          b[start + 10] || b[start + 11] || b[start + 12] > 1) return null
    } else if (kind === 'IHDR') {
      return null
    } else if (kind === 'IDAT') {
      if (imageEnded) return null
      image ||= size > 0
      if (frameControls) frameData ||= size > 0
    } else if (kind === 'acTL') {
      if (size !== 8 || frames || image) return null
      frames = view.getUint32(start)
      if (!frames) return null
    } else if (kind === 'fcTL' || kind === 'fdAT') {
      if (!frames || size < 4 || view.getUint32(start) !== sequence++) return null
      if (kind === 'fcTL') {
        if (size !== 26 || (frameControls > 0 && !frameData) || ++frameControls > frames) return null
        const w = view.getUint32(start + 4), h = view.getUint32(start + 8)
        if (!dimensions(w, h) || w + view.getUint32(start + 12) > width || h + view.getUint32(start + 16) > height ||
            (!image && (w !== width || h !== height)) || b[start + 24] > 2 || b[start + 25] > 1) return null
        nextFrame = imageEnded
        frameData = false
      } else {
        if (!nextFrame || size < 5) return null
        frameData = true
      }
    } else if (kind === 'IEND') {
      return size === 0 && end + 4 === b.length && image && frameControls === frames && (!frames || frameData)
        ? { width, height, animated: frames > 1, hasPrivateData } : null
    } else if (kind !== 'PLTE') {
      if ((b[i + 4] & 32) === 0) return null
      const displayChunks = ['bKGD', 'cHRM', 'cICP', 'cLLI', 'gAMA', 'hIST', 'iCCP', 'mDCV', 'pHYs', 'sBIT', 'sRGB', 'tRNS']
      if (!displayChunks.includes(kind)) {
        hasPrivateData = true
        cleanup?.remove(i, end + 4)
      }
    }
    i = end + 4
  }
  return null
}

function jpeg(b: Uint8Array, view: DataView, cleanup?: Cleanup): Picture | null {
  let width = 0, height = 0, hasPrivateData = false, scan = false, scanned = false
  for (let i = 2; i < b.length;) {
    const marker = i
    if (b[i++] !== 255) {
      if (!scan) return null
      scanned = true
      continue
    }
    while (b[i] === 255) i++
    const kind = b[i++]
    if (scan && (kind === 0 || (kind >= 0xd0 && kind <= 0xd7))) {
      scanned = true
      continue
    }
    scan = false
    if (kind === 0xd9) {
      return i === b.length && width && scanned ? { width, height, animated: false, hasPrivateData } : null
    }
    if (i + 2 > b.length || kind < 0xc0 || kind === 0xd8 || (kind >= 0xd0 && kind <= 0xd7)) return null
    const size = view.getUint16(i)
    const start = i + 2
    if (size < 2 || i + size > b.length) return null
    if (kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      if (width || size < 11 || size !== 8 + 3 * b[start + 5]) return null
      height = view.getUint16(start + 1)
      width = view.getUint16(start + 3)
      if (!dimensions(width, height)) return null
    } else if (kind === 0xda) {
      if (!width || size < 8 || size !== 6 + 2 * b[start]) return null
      scan = true
    } else if (![0xc4, 0xcc, 0xdb, 0xdc, 0xdd].includes(kind)) {
      const jfif = kind === 0xe0 && size === 16 && tag(b, start, 5) === 'JFIF\0' &&
        b[start + 12] === 0 && b[start + 13] === 0
      const icc = kind === 0xe2 && size >= 16 && tag(b, start, 12) === 'ICC_PROFILE\0'
      const adobe = kind === 0xee && size === 14 && tag(b, start, 5) === 'Adobe'
      if (!(jfif || icc || adobe)) {
        hasPrivateData = true
        cleanup?.remove(marker, i + size)
      }
    }
    i += size
  }
  return null
}

function gif(b: Uint8Array, view: DataView, cleanup?: Cleanup, probe = false): Picture | null {
  if (b.length < 14) return null
  const width = view.getUint16(6, true), height = view.getUint16(8, true)
  if (!probe && !dimensions(width, height)) return null
  const colorTable = (flags: number) => flags & 128 ? 3 * (2 << (flags & 7)) : 0
  let i = 13 + colorTable(b[10]), frames = 0, hasPrivateData = false
  const subBlocks = () => {
    while (i < b.length) {
      const size = b[i++]
      if (!size) return true
      i += size
    }
    return false
  }
  while (i < b.length) {
    const start = i
    const kind = b[i++]
    let privateBlock = false
    if (kind === 0x3b) {
      return i === b.length && frames ? { width, height, animated: frames > 1, hasPrivateData } : null
    }
    if (kind === 0x2c) {
      if (++frames > 1 && probe) return { width, height, animated: true, hasPrivateData }
      if (i + 10 > b.length) return null
      const x = view.getUint16(i, true), y = view.getUint16(i + 2, true)
      const w = view.getUint16(i + 4, true), h = view.getUint16(i + 6, true)
      if (!probe && (!dimensions(w, h) || x + w > width || y + h > height)) return null
      i += 9 + colorTable(b[i + 8])
      if (!probe && (b[i] < 2 || b[i] > 8 || !b[i + 1])) return null
      i++
    } else if (kind === 0x21) {
      const label = b[i++]
      if (!probe) {
        if (label === 0xf9) {
          if (b[i] !== 4 || b[i + 5] !== 0) return null
        } else if (label === 0xff) {
          if (b[i] !== 11) return null
          const identifier = tag(b, i + 1, 11)
          const loop = identifier === 'NETSCAPE2.0' || identifier === 'ANIMEXTS1.0'
          privateBlock = !loop || b[i + 12] !== 3 || b[i + 13] !== 1 || b[i + 16] !== 0
        } else {
          privateBlock = true
        }
      }
    } else {
      return null
    }
    if (!subBlocks()) return null
    if (privateBlock) {
      hasPrivateData = true
      cleanup?.remove(start, i)
    }
  }
  return null
}

function webp(b: Uint8Array, view: DataView, cleanup?: Cleanup): Picture | null {
  if (b.length < 20 || view.getUint32(4, true) + 8 !== b.length) return null
  const u24 = (i: number) => b[i] + 256 * b[i + 1] + 65536 * b[i + 2]
  let width = 0, height = 0, extended = false, animationFlag = false, animation = false, hasPrivateData = false
  let still = false, frames = 0

  function imageSize(kind: string, start: number, end: number) {
    if (kind === 'VP8L' && end - start > 5 && b[start] === 0x2f) {
      const fields = view.getUint32(start + 1, true)
      if (fields >>> 29 === 0) return [1 + (fields & 0x3fff), 1 + ((fields >>> 14) & 0x3fff)]
    }
    if (kind === 'VP8 ' && end - start > 10 && (b[start] & 1) === 0 &&
        b[start + 3] === 0x9d && b[start + 4] === 1 && b[start + 5] === 0x2a) {
      return [view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff]
    }
    return null
  }

  function frame(start: number, end: number) {
    if (end - start < 16 || (b[start + 15] & 0xfc) !== 0) return false
    const w = 1 + u24(start + 6), h = 1 + u24(start + 9)
    if (2 * u24(start) + w > width || 2 * u24(start + 3) + h > height) return false
    let image = false, removed = 0
    const sizeOffset = cleanup?.position(start - 4)
    for (let i = start + 16; i < end;) {
      if (i + 8 > end) return false
      const kind = tag(b, i)
      const size = view.getUint32(i + 4, true)
      const last = i + 8 + size
      const next = last + (size % 2)
      if (next > end || (next > last && b[last] !== 0)) return false
      if (kind === 'VP8 ' || kind === 'VP8L') {
        const found = imageSize(kind, i + 8, last)
        if (image || found?.[0] !== w || found?.[1] !== h) return false
        image = true
      } else if (kind !== 'ALPH') {
        hasPrivateData = true
        cleanup?.remove(i, next)
        removed += next - i
      }
      i = next
    }
    if (removed && sizeOffset !== undefined) cleanup?.resize(sizeOffset, end - start - removed)
    return image
  }

  for (let i = 12; i < b.length;) {
    if (i + 8 > b.length) return null
    const kind = tag(b, i)
    const size = view.getUint32(i + 4, true)
    const start = i + 8, end = start + size
    const next = end + (size % 2)
    if (next > b.length || (next > end && b[end] !== 0)) return null
    if (kind === 'VP8X') {
      if (i !== 12 || size !== 10 || (b[start] & 0xc1) || u24(start + 1)) return null
      extended = true
      animationFlag = Boolean(b[start] & 2)
      hasPrivateData ||= Boolean(b[start] & 12)
      width = 1 + u24(start + 4)
      height = 1 + u24(start + 7)
      if (!dimensions(width, height)) return null
    } else if (kind === 'VP8 ' || kind === 'VP8L') {
      const found = imageSize(kind, start, end)
      if (animationFlag || still || !found || !dimensions(found[0], found[1])) return null
      if (extended && (width !== found[0] || height !== found[1])) return null
      width = found[0]
      height = found[1]
      still = true
    } else if (kind === 'ANIM') {
      if (!animationFlag || animation || size !== 6) return null
      animation = true
    } else if (kind === 'ANMF') {
      if (!animation || !frame(start, end)) return null
      frames++
    } else if (kind !== 'ICCP' && kind !== 'ALPH') {
      hasPrivateData = true
      cleanup?.remove(i, next)
    }
    i = next
  }
  return still || frames ? { width, height, animated: frames > 0, hasPrivateData } : null
}

function tag(b: Uint8Array, offset: number, length = 4) {
  return String.fromCharCode(...b.subarray(offset, offset + length))
}

function pictureType(bytes: Uint8Array): PictureType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (tag(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (['GIF87a', 'GIF89a'].includes(tag(bytes, 0, 6))) return 'image/gif'
  if (tag(bytes, 0) === 'RIFF' && tag(bytes, 8) === 'WEBP') return 'image/webp'
  return null
}

const readers = { 'image/jpeg': jpeg, 'image/png': png, 'image/gif': gif, 'image/webp': webp }

function readPicture(bytes: Uint8Array, cleanup?: Cleanup): (Picture & { type: PictureType }) | null {
  const type = pictureType(bytes)
  if (!type) return null
  const picture = readers[type](bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), cleanup)
  return picture && { type, ...picture }
}

export function inspect(bytes: Uint8Array) {
  return readPicture(bytes)
}

// Only look for animation markers. The decoder can redraw stills with trailing data.
export function pictureAnimation(bytes: Uint8Array): boolean | null {
  const type = pictureType(bytes)
  if (!type) return null
  if (type === 'image/jpeg') return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (type === 'image/gif') return gif(bytes, view, undefined, true)?.animated ?? false
  if (type === 'image/png') {
    for (let i = 8; i + 8 <= bytes.length; i += 12 + view.getUint32(i)) {
      const kind = tag(bytes, i + 4)
      if (kind === 'acTL' && i + 12 <= bytes.length) return view.getUint32(i + 8) > 1
      if (kind === 'IDAT' || kind === 'IEND') break
    }
  } else {
    const end = Math.min(bytes.length, view.getUint32(4, true) + 8)
    for (let i = 12; i + 8 <= end;) {
      const kind = tag(bytes, i)
      if (kind === 'ANIM' || kind === 'ANMF' || (kind === 'VP8X' && (bytes[i + 8] & 2))) return true
      const size = view.getUint32(i + 4, true)
      i += 8 + size + size % 2
    }
  }
  return false
}

// For stills, the canvas redraw applies JPEG or PNG orientation before cleaning removes Exif.
export function cleanPicture<T extends ArrayBufferLike>(bytes: Uint8Array<T>): Uint8Array<T | ArrayBuffer> {
  let output: Uint8Array<ArrayBuffer> | undefined
  let written = 0, keptFrom = 0
  const picture = readPicture(bytes, {
    remove(start, end) {
      output ??= new Uint8Array(bytes.length)
      output.set(bytes.subarray(keptFrom, start), written)
      written += start - keptFrom
      keptFrom = end
    },
    position(offset) {
      return written + offset - keptFrom
    },
    resize(offset, size) {
      if (output) new DataView(output.buffer).setUint32(offset, size, true)
    },
  })
  if (!picture?.hasPrivateData) return bytes
  output ??= new Uint8Array(bytes.length)
  output.set(bytes.subarray(keptFrom), written)
  const clean = output.subarray(0, written + bytes.length - keptFrom)
  if (picture.type === 'image/webp') {
    if (tag(clean, 12) === 'VP8X') clean[20] &= ~12
    new DataView(clean.buffer).setUint32(4, clean.length - 8, true)
  }
  return clean
}
