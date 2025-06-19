import { describe, it, expect } from 'vitest'
import { objectMerge } from './'

describe('merge function', () => {
  it('should merge two simple objects', () => {
    const target = { a: 1 } as object
    const source = { b: 2 } as object
    const result = objectMerge(target, source)

    expect(result).toEqual({ a: 1, b: 2 })
  })

  it('should merge nested objects', () => {
    const target = { a: 1, b: { c: 2 } } as object
    const source = { b: { d: 3 }, e: 4 } as object
    const result = objectMerge(target, source)

    expect(result).toEqual({ a: 1, b: { c: 2, d: 3 }, e: 4 })
  })

  it('should merge multiple objects', () => {
    const target = { a: 1 } as object
    const source1 = { b: 2 } as object
    const source2 = { c: 3 } as object
    const result = objectMerge(target, source1, source2)

    expect(result).toEqual({ a: 1, b: 2, c: 3 })
  })

  it('should overwrite existing properties', () => {
    const target = { a: 1, b: 2 } as object
    const source = { b: 3, c: 4 } as object
    const result = objectMerge(target, source)

    expect(result).toEqual({ a: 1, b: 3, c: 4 })
  })

  it('should handle null and array values', () => {
    const target = { a: 1, b: null } as object
    const source = { b: [1, 2, 3], c: 4 }
    const result = objectMerge(target, source)

    expect(result).toEqual({ a: 1, b: [1, 2, 3], c: 4 })
  })

  it('should not mutate the original target object', () => {
    const target = { a: 1 } as object
    const source = { b: 2 } as object
    const result = objectMerge(target, source)

    expect(result).toEqual({ a: 1, b: 2 })
    expect(source).toEqual({ b: 2 }) // Target should remain unchanged
  })
})
