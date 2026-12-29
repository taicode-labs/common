import { describe, it, expect } from 'vitest'
import { mergeObjectsInto } from './object.js'

describe('merge 函数', () => {
  it('应该合并两个简单对象', () => {
    const target = { a: 1 } as object
    const source = { b: 2 } as object
    const result = mergeObjectsInto(target, source)

    expect(result).toEqual({ a: 1, b: 2 })
  })

  it('应该合并嵌套对象', () => {
    const target = { a: 1, b: { c: 2 } } as object
    const source = { b: { d: 3 }, e: 4 } as object
    const result = mergeObjectsInto(target, source)

    expect(result).toEqual({ a: 1, b: { c: 2, d: 3 }, e: 4 })
  })

  it('应该合并多个对象', () => {
    const target = { a: 1 } as object
    const source1 = { b: 2 } as object
    const source2 = { c: 3 } as object
    const result = mergeObjectsInto(target, source1, source2)

    expect(result).toEqual({ a: 1, b: 2, c: 3 })
  })

  it('应该覆盖现有属性', () => {
    const target = { a: 1, b: 2 } as object
    const source = { b: 3, c: 4 } as object
    const result = mergeObjectsInto(target, source)

    expect(result).toEqual({ a: 1, b: 3, c: 4 })
  })

  it('应该处理 null 和数组值', () => {
    const target = { a: 1, b: null } as object
    const source = { b: [1, 2, 3], c: 4 }
    const result = mergeObjectsInto(target, source)

    expect(result).toEqual({ a: 1, b: [1, 2, 3], c: 4 })
  })

  it('应该不改变原始目标对象', () => {
    const target = { a: 1 } as object
    const source = { b: 2 } as object
    const result = mergeObjectsInto(target, source)

    expect(result).toEqual({ a: 1, b: 2 })
    expect(source).toEqual({ b: 2 }) // Target should remain unchanged
  })
})
