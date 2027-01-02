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
    'listSelfOrganizationSetting',
    'listAnyOrganizationSetting',
    'listSharedOrganizationSetting',
    'listInheritedOrganizationSetting',
    'listSystemTemplate',
    'listSelfSetting',
    'getSystemInfo',
    'checkHealth',
    'querySelfUserMessage',
    'queryAnyUserEvent',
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
    ['listUserSetting', 'SelectScope'],
    ['listOrganizationSetting', 'SelectScope'],
    ['mapUserProfile', 'SelectScope'],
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
      { operationId: 'querySelfConfig', path: '/organization/config/query' },
    ])).toEqual([
      {
        operationId: 'querySelfConfig',
        reason: 'path 声明 organization 归属，operationId 必须包含 Organization OwnerType',
      },
    ])

    expect(validatePermissionOperationIds([
      { operationId: 'querySelfUserMessage', path: '/user/message/query' },
      { operationId: 'listSharedUserSetting', path: '/shared/user/setting/list' },
    ])).toEqual([])
  })

  it('SelfUser 不允许在 path 中指定目标 userId', () => {
    expect(validatePermissionOperationIds([
      { operationId: 'listSelfUserSetting', path: '/user/setting/list/{userId}' },
    ])).toEqual([
      {
        operationId: 'listSelfUserSetting',
        reason: 'SelfUser 表示当前认证用户，path 不得包含目标 userId；管理指定用户请使用 AnyUser',
      },
    ])

    expect(validatePermissionOperationIds([
      { operationId: 'listAnyUserSetting', path: '/user/setting/list/{userId}' },
    ])).toEqual([])
  })

  it('动作词必须与 path 最后一个静态 action 一致', () => {
    expect(validatePermissionOperationIds([
      { operationId: 'queryAnyUserEventByOwner', path: '/user/event/by-owner/query/{userId}' },
      { operationId: 'getEventClassByKey', path: '/event/class/by-key/get/{classKey}' },
      { operationId: 'previewEmailTemplateWithContent', path: '/email/template/with-content/preview' },
    ])).toEqual([])

    expect(validatePermissionOperationIds([
      { operationId: 'queryAnyUserEventById', path: '/user/event/query/{userId}' },
    ])).toEqual([
      {
        operationId: 'queryAnyUserEventById',
        reason: 'operationId 的 By 片段未出现在 path action 前',
      },
      {
        operationId: 'queryAnyUserEventById',
        reason: 'operationId 的 Id 片段未出现在 path action 前',
      },
    ])

    expect(validatePermissionOperationIds([
      { operationId: 'previewEmailTemplateWithContent', path: '/email/template/preview' },
    ])).toEqual([
      {
        operationId: 'previewEmailTemplateWithContent',
        reason: 'operationId 的 With 片段未出现在 path action 前',
      },
      {
        operationId: 'previewEmailTemplateWithContent',
        reason: 'operationId 的 Content 片段未出现在 path action 前',
      },
    ])

    expect(validatePermissionOperationIds([
      { operationId: 'listAnyUserSetting', path: '/user/setting/get/{userId}' },
    ])).toEqual([
      {
        operationId: 'listAnyUserSetting',
        reason: 'operationId 的动作词是 list，path 最后一个静态段必须是 action list',
      },
    ])
  })

  it('框架内置端点保留稳定 path，不参与业务 action 推导', () => {
    expect(validatePermissionOperationIds([
      { operationId: 'getRoot', path: '/' },
      { operationId: 'checkHealth', path: '/health' },
      { operationId: 'getOpenApiDocument', path: '/system/openapi' },
      { operationId: 'checkSystemHealth', path: '/system/health' },
      { operationId: 'getSystemInfo', path: '/system/info' },
    ])).toEqual([])

    expect(validatePermissionOperationIds([
      { operationId: 'getHealth', path: '/health/get' },
    ])).toEqual([])
    expect(validatePermissionOperationIds([
      { operationId: 'getStatus', path: '/system/custom-status' },
    ]).map(violation => violation.reason)).toContain('operationId 的动作词是 get，path 最后一个静态段必须是 action get')
  })

  it('pathParams 只能位于 action 之后', () => {
    expect(validatePermissionOperationIds([
      { operationId: 'getAnyUserEvent', path: '/user/{userId}/event/get/{eventId}' },
    ])).toEqual([
      {
        operationId: 'getAnyUserEvent',
        reason: 'pathParams 必须位于最后一个静态 action 段之后',
      },
    ])
  })

  it('校验失败抛出包含全部明细的错误', () => {
    expect(() => assertPermissionOperationIds([{ operationId: 'getMe' }, { operationId: 'listUsers' }])).toThrow(/operationId 规则校验失败/)
    expect(() => assertPermissionOperationIds([{ operationId: 'getMe' }, { operationId: 'listUsers' }])).toThrow(/getMe/)
    expect(() => assertPermissionOperationIds([{ operationId: 'getMe' }, { operationId: 'listUsers' }])).toThrow(/listUsers/)
  })
})
