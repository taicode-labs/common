import { describe, expect, it } from 'vitest'

import { extractPermissionCatalog } from './permission-operations.js'

const spec = {
  paths: {
    '/users': {
      get: {
        operationId: 'listUsers',
        summary: '列出用户',
        description: '分页列出用户',
        tags: ['users'],
        'x-permissions': ['account.basic', 'account.basic', '', 42],
      },
      post: {
        operationId: 'createUser',
        summary: '创建用户',
        'x-permissions': 'account.basic',
      },
    },
    '/health': {
      get: { summary: '没有 operationId 的操作被跳过' },
    },
  },
}

describe('extractPermissionCatalog', () => {
  it('按 path / method 顺序提取操作，只做结构搬运', () => {
    const { operations } = extractPermissionCatalog(spec)

    expect(operations).toEqual([
      {
        operation: 'listUsers',
        summary: '列出用户',
        description: '分页列出用户',
        tags: ['users'],
        permissions: ['account.basic'],
      },
      {
        operation: 'createUser',
        summary: '创建用户',
        description: '',
        tags: [],
        permissions: [],
      },
    ])
  })

  it('缺少 paths / 空文档 → 空目录', () => {
    expect(extractPermissionCatalog(undefined)).toEqual({ operations: [] })
    expect(extractPermissionCatalog({})).toEqual({ operations: [] })
  })

  it('没有 operationId 的操作被跳过', () => {
    const operations = extractPermissionCatalog(spec).operations.map((item) => item.operation)

    expect(operations).not.toContain(undefined)
    expect(operations).toHaveLength(2)
  })
})
