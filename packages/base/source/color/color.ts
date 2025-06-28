type SeedValue = number | string | null

function normalizeSeed(value: SeedValue): number {
  if (typeof value === 'number') {
    return value
  }

  if (typeof value === 'string') {
    return value.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0)
  }

  return 0
}

export function getRandomColor(seed: SeedValue) {
  // 使用 asciiSum 生成 HSL 值
  const hue = normalizeSeed(seed) % 360 // 色相（0-360）
  const saturation = 80 // 饱和度（0-100）
  const lightness = 45 // 明度（0-100）

  return (offset: SeedValue, range: number = 360) => {
    const normalizedOffset = normalizeSeed(offset)
    console.log('normalizedOffset', offset, normalizedOffset)

    const finalHue = (hue + normalizedOffset) % range
    return `hsl(${finalHue}, ${saturation}%, ${lightness}%)`
  }
}

export function getRandomColors(seed: SeedValue, interval: number, count: number) {
  const colors = []
  const colorFunc = getRandomColor(seed)
  for (let i = 0; i < count; i++) {
    colors.push(colorFunc(i * interval))
  }
  return colors
}

export function interpolateColors(color1: string, color2: string, steps: number) {
  function parseHSL(color: string): [number, number, number] {
    const match = color.match(/hsl\((\d+),\s*(\d+)%?,\s*(\d+)%?\)/)
    if (!match) {
      throw new Error(`Invalid HSL color: ${color}`)
    }
    return [parseInt(match[1]), parseInt(match[2]), parseInt(match[3])]
  }

  function hslToString(h: number, s: number, l: number): string {
    return `hsl(${Math.round(h)}, ${Math.round(s)}%, ${Math.round(l)}%)`
  }

  const [h1, s1, l1] = parseHSL(color1)
  const [h2, s2, l2] = parseHSL(color2)

  return (index: number): string => {
    if (index < 0 || index > steps) {
      throw new Error(`Index out of bounds: ${index}. Valid range is 0 to ${steps}.`)
    }

    // 当steps为0时，直接返回第一个颜色
    if (steps === 0) {
      return hslToString(h1, s1, l1)
    }

    const ratio = index / steps
    const h = h1 + (h2 - h1) * ratio
    const s = s1 + (s2 - s1) * ratio
    const l = l1 + (l2 - l1) * ratio
    return hslToString(h, s, l)
  }
}

export type { SeedValue }
