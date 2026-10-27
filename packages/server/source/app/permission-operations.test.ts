import { describe, expect, it } from 'vitest'

import { extractPermissionOperations } from './permission-operations.js'

/**
 * `extractPermissionOperations`（设计 §5.2，框架内置）契约。
 *
 * 口径与各仓原自写实现一致：逐 path → 逐 method，缺 `operationId` 跳过；缺 `paths` / 空文档 → `[]`；
 * `summary` / `description` / `tags` 缺省归一为 `''` / `''` / `[]`。
 */
describe('extractPermissionOperations（设计 §5.2）', () => {
  it('提取 operationId 与可选元信息（summary / description / tags）', () => {
    expect(
      extractPermissionOperations({
        paths: {
          '/release/list': {
            post: {
              operationId: 'listRelease',
              summary: 'List releases',
              description: 'Returns available releases.',
              tags: ['Release'],
            },
          },
        },
      }),
    ).toEqual([
      {
        operation: 'listRelease',
        summary: 'List releases',
        description: 'Returns available releases.',
        tags: ['Release'],
      },
    ])
  })

  it('可选元信息缺省归一，且跳过无 operationId 的条目', () => {
    expect(
      extractPermissionOperations({
        paths: {
          '/release/create': {
            post: { operationId: 'createRelease' },
            parameters: { description: 'Shared parameters' },
          },
        },
      }),
    ).toEqual([
      {
        operation: 'createRelease',
        summary: '',
        description: '',
        tags: [],
      },
    ])
  })

  it('缺 paths 时返回空数组', () => {
    expect(extractPermissionOperations({})).toEqual([])
  })

  it('空文档 / 非对象入参返回空数组', () => {
    expect(extractPermissionOperations({ paths: {} })).toEqual([])
    expect(extractPermissionOperations(undefined)).toEqual([])
  })

  it('多路径 + 多方法：按 paths → methods 的遍历序全量提取', () => {
    expect(
      extractPermissionOperations({
        paths: {
          '/widget/list': {
            get: { operationId: 'listWidget', tags: ['Widget'] },
            post: { operationId: 'queryWidget' },
          },
          '/widget/create': {
            post: { operationId: 'createWidget', summary: 'Create widget' },
          },
        },
      }),
    ).toEqual([
      { operation: 'listWidget', summary: '', description: '', tags: ['Widget'] },
      { operation: 'queryWidget', summary: '', description: '', tags: [] },
      { operation: 'createWidget', summary: 'Create widget', description: '', tags: [] },
    ])
  })
})
