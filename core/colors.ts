export const postColors = [
  { stage: '#8be3ae', bar: '#0b7f47' },
  { stage: '#ffb9d6', bar: '#e0207a' },
  { stage: '#ffe9a0', bar: '#c44a00' },
  { stage: '#d3bbff', bar: '#7a35d6' },
  { stage: '#8fe3e1', bar: '#0a7c7a' },
] as const

export function contrastWithWhite(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return 0
  const linear = (i: number) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 1.05 / (0.05 + 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5))
}

function tint(hue: number, saturation: number, light: number): string {
  const a = saturation * Math.min(light, 1 - light)
  const channels = [0, 8, 4].map((n) => {
    const k = (n + hue / 30) % 12
    const c = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(255 * c).toString(16).padStart(2, '0')
  })
  return '#' + channels.join('')
}

export function pickColors(rgba: ArrayLike<number>, width: number, height: number): { stage: string; bar: string } {
  const areas = new Uint32Array(36)
  const stepX = Math.max(1, Math.floor(width / 128))
  const stepY = Math.max(1, Math.floor(height / 128))
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const i = (y * width + x) * 4
      if (rgba[i + 3] < 128) continue
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2]
      const high = Math.max(r, g, b)
      const span = high - Math.min(r, g, b)
      if (span < 24) continue
      const hue = high === r ? (g - b) / span : high === g ? 2 + (b - r) / span : 4 + (r - g) / span
      areas[Math.round((hue + 6) * 6) % areas.length] += rgba[i + 3]
    }
  }
  const largest = areas.indexOf(Math.max(...areas))
  if (!areas[largest]) return postColors[(width + height) % postColors.length]
  const hue = largest * 10
  let light = 0.48
  let bar = tint(hue, 0.78, light)
  while (contrastWithWhite(bar) < 4.5) {
    light -= 0.01
    bar = tint(hue, 0.78, light)
  }
  return { stage: tint(hue, 0.68, 0.79), bar }
}
