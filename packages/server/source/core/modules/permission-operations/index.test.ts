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
      { operation: 'listUser', summary: '列表', description: '分页列出用户', tags: ['用户'], roles: [] },
      { operation: 'createUser', summary: '创建', description: '创建用户', tags: ['用户'], roles: [] },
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
      { operation: 'listUser', summary: '', description: '', tags: [], roles: [] },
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
  const RELEASE_BASE = {
    id: '0f1e2d3c-4b5a-4968-8776-655443322110',
    name: '版本基本权限',
    description: '获取和下载软件版本信息',
    global: true,
  }

  it('从 x-permission 读 grants 与 roles', () => {
    const spec = {
      paths: {
        '/release': {
          get: {
            operationId: 'getRelease',
            summary: '获取版本',
            description: '获取版本信息',
            tags: ['版本'],
            'x-permission': { roles: [RELEASE_BASE], grants: [RELEASE_BASE.id] },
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
          roles: [RELEASE_BASE.id],
        },
      ],
      roles: [RELEASE_BASE],
    })
  })

  it('没有 x-permission 时 grants 归一为空数组、roles 为空', () => {
    const spec = { paths: { '/user': { get: { operationId: 'getUser' } } } }

    expect(extractPermissionCatalog(spec)).toEqual({
      operations: [{ operation: 'getUser', summary: '', description: '', tags: [], roles: [] }],
      roles: [],
    })
  })

  it('同一 roleId 重复声明按 id 去重，后者覆盖前者', () => {
    const renamed = { ...RELEASE_BASE, description: '覆盖后的描述' }
    const spec = {
      paths: {
        '/a': { get: { operationId: 'opA', 'x-permission': { roles: [RELEASE_BASE], grants: [RELEASE_BASE.id] } } },
        '/b': { get: { operationId: 'opB', 'x-permission': { roles: [renamed], grants: [RELEASE_BASE.id] } } },
      },
    }

    const catalog = extractPermissionCatalog(spec)
    expect(catalog.roles).toEqual([renamed])
    expect(catalog.operations.map((item) => item.roles)).toEqual([[RELEASE_BASE.id], [RELEASE_BASE.id]])
  })

  it('丢弃结构不成立的声明（缺 id 的角色、非字符串 grants、空字符串）', () => {
    const spec = {
      paths: {
        '/a': {
          get: {
            operationId: 'opA',
            'x-permission': {
              roles: [{ id: '', name: '空 id' }, { name: '缺 id' }],
              grants: ['', 42, 'valid-role-id'],
            },
          },
        },
      },
    }

    expect(extractPermissionCatalog(spec)).toEqual({
      operations: [{ operation: 'opA', summary: '', description: '', tags: [], roles: ['valid-role-id'] }],
      roles: [],
    })
  })
})
