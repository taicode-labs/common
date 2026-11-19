import { describe, expect, it } from 'vitest'

import { extractPermissionCatalog, extractPermissionOperations } from './index.js'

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
      { operation: 'listUser', summary: '列表', description: '分页列出用户', tags: ['用户'], permissions: [] },
      { operation: 'createUser', summary: '创建', description: '创建用户', tags: ['用户'], permissions: [] },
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
      { operation: 'listUser', summary: '', description: '', tags: [], permissions: [] },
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

describe('extractPermissionCatalog', () => {
  it('x-permissions 是角色 key 数组时原样落到 permissions', () => {
    const spec = {
      paths: {
        '/release': {
          get: {
            operationId: 'getRelease',
            summary: '获取版本',
            description: '获取版本信息',
            tags: ['版本'],
            'x-permissions': ['release.basic', 'release.download'],
          },
        },
      },
    }

    expect(extractPermissionCatalog(spec)).toEqual({
      operations: [
        {
          operation: 'getRelease',
          summary: '获取版本',
          description: '获取版本信息',
          tags: ['版本'],
          permissions: ['release.basic', 'release.download'],
        },
      ],
    })
  })

  it('没有 x-permissions 时 permissions 归一为空数组', () => {
    const spec = { paths: { '/user': { get: { operationId: 'getUser' } } } }

    expect(extractPermissionCatalog(spec)).toEqual({
      operations: [{ operation: 'getUser', summary: '', description: '', tags: [], permissions: [] }],
    })
  })

  it('x-permissions 不是数组时按「没有声明」处理（含旧的对象形状）', () => {
    const spec = {
      paths: {
        '/a': { get: { operationId: 'opObject', 'x-permissions': { roles: [], grants: ['legacy.role'] } } },
        '/b': { get: { operationId: 'opString', 'x-permissions': 'account.basic' } },
        '/c': { get: { operationId: 'opNull', 'x-permissions': null } },
      },
    }

    expect(extractPermissionCatalog(spec).operations.map((item) => item.permissions)).toEqual([[], [], []])
  })

  it('丢弃空串 / 非字符串，并对重复 key 保序去重', () => {
    const spec = {
      paths: {
        '/a': {
          get: {
            operationId: 'opA',
            'x-permissions': ['', 42, 'account.basic', 'account.admin', 'account.basic', null],
          },
        },
      },
    }

    expect(extractPermissionCatalog(spec).operations[0]?.permissions).toEqual(['account.basic', 'account.admin'])
  })

  it('目录只含 operations（角色元数据不在文档里）', () => {
    const spec = { paths: { '/a': { get: { operationId: 'opA', 'x-permissions': ['account.basic'] } } } }

    expect(Object.keys(extractPermissionCatalog(spec))).toEqual(['operations'])
  })
})
