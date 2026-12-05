import { describe, expect, it } from 'vitest'

import { assertPermissionOperationIds, validatePermissionOperationIds } from './operation-id.js'

function reasons(operation: string): string[] {
  return validatePermissionOperationIds([{ operationId: operation }]).map((violation) => violation.reason)
}

describe('operationId 规则', () => {
  it.each([
    'listSelfUserSetting',
    'listAnyUserSetting',
    'listSharedUserSetting',
    'listInheritedUserSetting',
    'listUserSetting',
    'listSelfOrganizationSetting',
    'listAnyOrganizationSetting',
    'listSharedOrganizationSetting',
    'listInheritedOrganizationSetting',
    'listOrganizationSetting',
    'listSystemTemplate',
    'listSelfSetting',
    'getSystemInfo',
    'healthCheck',
    'querySelfUserMessage',
    'queryAnyUserEvent',
    'mapUserProfile',
    'mapAnyUserProfile',
  ])('合法：%s', (operation) => {
    expect(validatePermissionOperationIds([{ operationId: operation }])).toEqual([])
  })

  it.each([
    ['getCurrentUser', 'CurrentUser'],
    ['updateSpecifyUser', 'SpecifyUser'],
    ['queryAllUserEvent', 'All'],
    ['listMessagesForUser', 'ForUser'],
    ['getMe', 'Self'],
    ['listDelegatedUserSetting', 'Delegated'],
    ['listSelfSharedUserSetting', 'SelectScope'],
    ['listAnySharedUserSetting', 'SelectScope'],
    ['listTargetUserSetting', 'Target'],
    ['listUserSelfSetting', '固定顺序'],
    ['listUserOrganizationSetting', 'OwnerType'],
    ['listAllMessages', '单数'],
    ['listMessages', '单数'],
    ['listSharedOutUserSetting', 'SharedOut'],
    ['batchGetUser', 'batch<Action>'],
    ['batchSuspendUser', 'batch<Action>'],
    ['ListUsers', 'ASCII camelCase'],
    ['list-users', 'ASCII camelCase'],
    ['', '不能为空'],
  ])('非法：%s', (operation, expected) => {
    expect(reasons(operation).join('\n')).toContain(expected)
  })

  it('重复 operationId 阻断', () => {
    expect(validatePermissionOperationIds([{ operationId: 'listSelfUserSetting' }, { operationId: 'listSelfUserSetting' }])).toEqual([
      { operationId: 'listSelfUserSetting', reason: 'operationId 重复 2 次，必须全局唯一' },
    ])
  })

  it('User 归属必须与 path 的 /user 段一致', () => {
    expect(validatePermissionOperationIds([
      { operationId: 'querySelfUserMessage', path: '/message/query' },
    ])).toEqual([
      {
        operationId: 'querySelfUserMessage',
        reason: 'operationId 声明 User 归属，path 必须包含 /user 归属段',
      },
    ])

    expect(validatePermissionOperationIds([
      { operationId: 'querySelfMessage', path: '/user/message/query' },
    ])).toEqual([
      {
        operationId: 'querySelfMessage',
        reason: 'path 声明 user 归属，operationId 必须包含 User OwnerType',
      },
    ])

    expect(validatePermissionOperationIds([
      { operationId: 'querySelfUserMessage', path: '/user/message/query' },
      { operationId: 'listSharedUserSetting', path: '/shared/user/setting/list' },
    ])).toEqual([])
  })

  it('校验失败抛出包含全部明细的错误', () => {
    expect(() => assertPermissionOperationIds([{ operationId: 'getMe' }, { operationId: 'listUsers' }])).toThrow(/operationId 规则校验失败/)
    expect(() => assertPermissionOperationIds([{ operationId: 'getMe' }, { operationId: 'listUsers' }])).toThrow(/getMe/)
    expect(() => assertPermissionOperationIds([{ operationId: 'getMe' }, { operationId: 'listUsers' }])).toThrow(/listUsers/)
  })
})
