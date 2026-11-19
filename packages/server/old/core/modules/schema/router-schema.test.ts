import { describe, expect, it } from 'vitest'

import { routerSchema } from './router-schema.js'

const FULL_SCHEMA = {
  operationId: 'listUser',
  summary: '列表',
  description: '分页列出用户',
  tags: ['用户'],
  'x-permissions': [],
}

describe('routerSchema', () => {
  it('permissions 角色 key 数组被映射成 OpenAPI vendor 扩展 x-permissions（文档是权限目录唯一真源）', () => {
    const schema = routerSchema({
      ...FULL_SCHEMA,
      permissions: ['release.basic', 'release.download'],
    })

    expect(schema['x-permissions']).toEqual(['release.basic', 'release.download'])
    expect('permissions' in schema).toBe(false)
    expect(schema.operationId).toBe('listUser')
  })

  it('x-permissions 是普通数组，改调用方自己的数组不会影响已生成的 schema', () => {
    const permissions = ['release.basic']

    const schema = routerSchema({ ...FULL_SCHEMA, permissions })
    permissions.push('release.admin')

    expect(schema['x-permissions']).toEqual(['release.basic'])
  })

  it('空数组是「显式声明不需要任何角色」，与未声明（不产生字段）区分', () => {
    const schema = routerSchema({ ...FULL_SCHEMA, permissions: [] })

    expect(schema['x-permissions']).toEqual([])
  })
})