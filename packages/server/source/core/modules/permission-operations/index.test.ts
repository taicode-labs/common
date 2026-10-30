import { describe, expect, it } from 'vitest'

import { extractPermissionOperations } from './index.js'

describe('extractPermissionOperations', () => {
  it('从 OpenAPI 文档的 paths 提取操作', () => {
    const spec = {
      paths: {
        '/user': {
          get: { operationId: 'listUser', summary: '列表', description: '分页列出用户', tags: ['用户'] },
          post: { operationId: 'createUser', summary: '创建', description: '创建用户', tags: ['用户'] },
        },
      },
    }

    expect(extractPermissionOperations(spec)).toEqual([
      { operation: 'listUser', summary: '列表', description: '分页列出用户', tags: ['用户'] },
      { operation: 'createUser', summary: '创建', description: '创建用户', tags: ['用户'] },
    ])
  })

  it('跳过没有 operationId 的条目（parameters / vendor 扩展 / 未声明 schema 的路由）', () => {
    const spec = {
      paths: {
        '/user': {
          parameters: [{ name: 'id', in: 'path' }],
          get: { operationId: 'listUser' },
        },
      },
    }

    expect(extractPermissionOperations(spec).map((item) => item.operation)).toEqual(['listUser'])
  })

  it('summary / description / tags 缺省归一为空值', () => {
    const spec = { paths: { '/user': { get: { operationId: 'listUser' } } } }

    expect(extractPermissionOperations(spec)).toEqual([
      { operation: 'listUser', summary: '', description: '', tags: [] },
    ])
  })

  it('文档缺失或没有 paths 时返回空数组', () => {
    expect(extractPermissionOperations(undefined)).toEqual([])
    expect(extractPermissionOperations(null)).toEqual([])
    expect(extractPermissionOperations({})).toEqual([])
    expect(extractPermissionOperations({ paths: {} })).toEqual([])
  })

  it('只按 paths 取，文档里没有的条目不会凭空出现', () => {
    const spec = { paths: { '/user': { get: { operationId: 'listUser' } } } }

    expect(extractPermissionOperations(spec).map((item) => item.operation)).toEqual(['listUser'])
  })
})
