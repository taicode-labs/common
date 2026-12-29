import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createColorGenerator, createColorPalette, createColorInterpolator } from './color.js'

describe('createColorGenerator 函数', () => {
  // Mock console.log to avoid noise in tests
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('应该为相同的种子生成一致的颜色', () => {
    const colorFunc = createColorGenerator(123)
    const color1 = colorFunc(0)
    const color2 = colorFunc(0)
    
    expect(color1).toBe(color2)
    expect(color1).toMatch(/^hsl\(\d+, 80%, 45%\)$/)
  })

  it('应该处理数字种子', () => {
    const colorFunc = createColorGenerator(42)
    const color = colorFunc(0)
    
    expect(color).toMatch(/^hsl\(\d+, 80%, 45%\)$/)
  })

  it('应该处理字符串种子', () => {
    const colorFunc = createColorGenerator('test')
    const color = colorFunc(0)
    
    expect(color).toMatch(/^hsl\(\d+, 80%, 45%\)$/)
  })

  it('应该处理 null 种子', () => {
    const colorFunc = createColorGenerator(null)
    const color = colorFunc(0)
    
    expect(color).toBe('hsl(0, 80%, 45%)')
  })

  it('应该为不同的偏移量生成不同的颜色', () => {
    const colorFunc = createColorGenerator(123)
    const color1 = colorFunc(0)
    const color2 = colorFunc(100)
    
    expect(color1).not.toBe(color2)
  })

  it('应该遵守自定义范围参数', () => {
    const colorFunc = createColorGenerator(123)
    const color = colorFunc(50, 180)
    
    // 解析HSL值
    const match = color.match(/hsl\((\d+), 80%, 45%\)/)
    expect(match).toBeTruthy()
    const hue = parseInt(match![1])
    expect(hue).toBeLessThan(180)
  })
})

describe('createColorPalette 函数', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('应该生成指定数量的颜色', () => {
    const colors = createColorPalette(123, 50, 5)
    
    expect(colors).toHaveLength(5)
    colors.forEach(color => {
      expect(color).toMatch(/^hsl\(\d+, 80%, 45%\)$/)
    })
  })

  it('应该以间隔生成不同的颜色', () => {
    const colors = createColorPalette(123, 50, 3)
    
    expect(colors[0]).not.toBe(colors[1])
    expect(colors[1]).not.toBe(colors[2])
  })

  it('应该处理零计数', () => {
    const colors = createColorPalette(123, 50, 0)
    
    expect(colors).toHaveLength(0)
  })
})

describe('createColorInterpolator 函数', () => {
  it('应该在两个 HSL 颜色之间插值', () => {
    const interpolate = createColorInterpolator('hsl(0, 80%, 45%)', 'hsl(120, 80%, 45%)', 2)
    
    const color0 = interpolate(0)
    const color1 = interpolate(1)
    const color2 = interpolate(2)
    
    expect(color0).toBe('hsl(0, 80%, 45%)')
    expect(color1).toBe('hsl(60, 80%, 45%)')
    expect(color2).toBe('hsl(120, 80%, 45%)')
  })

  it('应该处理不同的饱和度和明度值', () => {
    const interpolate = createColorInterpolator('hsl(0, 50%, 30%)', 'hsl(0, 90%, 70%)', 1)
    
    const color0 = interpolate(0)
    const color1 = interpolate(1)
    
    expect(color0).toBe('hsl(0, 50%, 30%)')
    expect(color1).toBe('hsl(0, 90%, 70%)')
  })

  it('应该为无效的 HSL 颜色格式抛出错误', () => {
    expect(() => {
      createColorInterpolator('invalid-color', 'hsl(120, 80%, 45%)', 2)
    }).toThrow('Invalid HSL color: invalid-color')
  })

  it('应该为索引超出边界抛出错误', () => {
    const interpolate = createColorInterpolator('hsl(0, 80%, 45%)', 'hsl(120, 80%, 45%)', 2)
    
    expect(() => {
      interpolate(-1)
    }).toThrow('Index out of bounds: -1. Valid range is 0 to 2.')
    
    expect(() => {
      interpolate(3)
    }).toThrow('Index out of bounds: 3. Valid range is 0 to 2.')
  })

  it('应该处理零步骤', () => {
    const interpolate = createColorInterpolator('hsl(0, 80%, 45%)', 'hsl(120, 80%, 45%)', 0)
    
    const color = interpolate(0)
    // 当步骤为0时，应该返回第一个颜色
    expect(color).toBe('hsl(0, 80%, 45%)')
  })
})
