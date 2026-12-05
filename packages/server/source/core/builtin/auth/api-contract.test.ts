import { describe, expect, it } from 'vitest'

import {
  assertPermissionOpenApi,
  readOpenApiService,
  readOpenApiVersion,
  validatePermissionOpenApi,
} from './api-contract.js'

interface TestDocument {
  openapi: string
  info: { title: string; version: string }
  'x-service': string
  paths: Record<string, Record<string, unknown>>
}

function validDocument(): TestDocument {
  return {
    openapi: '3.0.3',
    info: { title: 'Notice', version: '1.2.3' },
    'x-service': 'notice',
    paths: {
      '/user/setting/list/{userId}': {
        post: {
          operationId: 'listAnyUserSetting',
          summary: '列出用户设置',
          description: '按用户列出设置。',
          tags: ['用户设置'],
          'x-roles': ['notice/admin'],
          parameters: [
            { name: 'userId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'page', in: 'query', required: false, schema: { type: 'number' } },
            { name: 'X-Trace-Id', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    keyword: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'OK',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      total: { type: 'number' },
                      list: { type: 'array' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  }
}

function reasons(document: unknown, expectedService?: string): string[] {
  return validatePermissionOpenApi(document, { expectedService }).map(violation => violation.reason)
}

describe('validatePermissionOpenApi', () => {
  it('完整 OpenAPI 通过，服务名和版本从文档读取', () => {
    const document = validDocument()

    expect(validatePermissionOpenApi(document, { expectedService: 'notice', expectedVersion: '1.2.3' })).toEqual([])
    expect(readOpenApiService(document)).toBe('notice')
    expect(readOpenApiVersion(document)).toBe('1.2.3')
  })

  it('缺少或伪造服务身份时阻断', () => {
    const missing = validDocument() as Partial<TestDocument>
    delete missing['x-service']
    expect(reasons(missing).join('\n')).toContain('x-service')

    const invalid = validDocument()
    invalid['x-service'] = 'Notice_Service'
    expect(reasons(invalid).join('\n')).toContain('kebab-case')

    expect(reasons(validDocument(), 'account').join('\n')).toContain('与注册凭证绑定的服务名 "account" 不一致')
  })

  it('缺少版本或版本不一致时阻断', () => {
    const missing = validDocument()
    missing.info.version = ''
    expect(reasons(missing).join('\n')).toContain('info.version')

    expect(reasons(validDocument(), undefined)).toEqual([])
    expect(validatePermissionOpenApi(validDocument(), { expectedVersion: '9.9.9' }).map(item => item.reason).join('\n'))
      .toContain('与注册凭证声明的版本 "9.9.9" 不一致')
  })

  it('path 变量必须 declaration 与 path 双向一致且 required', () => {
    const unbound = validDocument()
    const operation = unbound.paths['/user/setting/list/{userId}']!.post as { parameters: Array<Record<string, unknown>> }
    operation.parameters.splice(0, 1)
    expect(reasons(unbound).join('\n')).toContain('path 参数 {userId} 未在 OpenAPI parameters 中声明')

    const missingInPath = validDocument()
    const pathOperation = missingInPath.paths['/user/setting/list/{userId}']!.post as { parameters: Array<Record<string, unknown>> }
    pathOperation.parameters[0]!.name = 'organizationId'
    expect(reasons(missingInPath).join('\n')).toContain('path 中不存在 {organizationId}')

    const optional = validDocument()
    const optionalOperation = optional.paths['/user/setting/list/{userId}']!.post as { parameters: Array<Record<string, unknown>> }
    optionalOperation.parameters[0]!.required = false
    expect(reasons(optional).join('\n')).toContain('必须声明 required: true')
  })

  it('禁止裸 {id}、参数后静态段和错误 owner 顺序', () => {
    const bare = validDocument()
    bare.paths = {
      '/user/get/{id}': {
        post: {
          operationId: 'getAnyUser',
          summary: '获取用户',
          description: '获取用户。',
          tags: ['用户'],
          'x-roles': [],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } },
        },
      },
    }
    expect(reasons(bare).join('\n')).toContain('禁止使用裸 path 参数 {id}')

    const staticAfter = validDocument()
    staticAfter.paths['/user/setting/list/{userId}/detail'] = staticAfter.paths['/user/setting/list/{userId}']!
    delete staticAfter.paths['/user/setting/list/{userId}']
    expect(reasons(staticAfter).join('\n')).toContain('path 参数之后不能再出现静态段 detail')

    const wrongOrder = validDocument()
    const orderOperation = wrongOrder.paths['/user/setting/list/{userId}']!.post as { parameters: Array<Record<string, unknown>> }
    orderOperation.parameters.push({ name: 'organizationId', in: 'path', required: true, schema: { type: 'string' } })
    wrongOrder.paths['/user/list/{userId}/{organizationId}'] = wrongOrder.paths['/user/setting/list/{userId}']!
    delete wrongOrder.paths['/user/setting/list/{userId}']
    expect(reasons(wrongOrder).join('\n')).toContain('多个 path 参数必须按 owner → 子资源顺序排列')
  })

  it('path 参数前必须有静态 action 段', () => {
    const document = validDocument()
    document.paths['/{userId}/setting/list'] = document.paths['/user/setting/list/{userId}']!
    delete document.paths['/user/setting/list/{userId}']

    expect(reasons(document).join('\n')).toContain('path 参数前必须存在静态 action 段')
  })

  it('operationId 动作必须与 path action 对应', () => {
    const document = validDocument()
    const operation = document.paths['/user/setting/list/{userId}']!.post as Record<string, unknown>
    operation.operationId = 'getAnyUserSetting'

    expect(reasons(document).join('\n')).toContain('operationId 动作家族必须与 path action "list" 一致')
  })

  it('map 与认证复合动作按完整动作家族匹配 path action', () => {
    const map = validDocument()
    const template = map.paths['/user/setting/list/{userId}']!.post as Record<string, unknown>
    map.paths = {
      '/user/profile/map': {
        post: {
          ...template,
          operationId: 'mapAnyUserProfile',
          parameters: [],
        },
      },
    }
    expect(reasons(map).join('\n')).not.toContain('动作家族')

    const emailVerify = validDocument()
    emailVerify.paths = {
      '/auth/email/sign-up/verify': {
        post: {
          ...template,
          operationId: 'emailSignUpVerify',
          parameters: [],
        },
      },
    }
    expect(reasons(emailVerify).join('\n')).not.toContain('动作家族')

    const oauthCallback = validDocument()
    oauthCallback.paths = {
      '/auth/github/oauth/callback': {
        post: {
          ...template,
          operationId: 'gitHubOAuthCallback',
          parameters: [],
        },
      },
    }
    expect(reasons(oauthCallback).join('\n')).not.toContain('动作家族')
  })

  it.each([
    ['batchGetUser', '/user/batch-get'],
    ['batchSuspendUser', '/user/batch-suspend'],
  ])('batch<Action> 暂不提供：%s', (operationId, path) => {
    const document = validDocument()
    const template = document.paths['/user/setting/list/{userId}']!.post as Record<string, unknown>
    document.paths = {
      [path]: {
        post: {
          ...template,
          operationId,
          parameters: [],
        },
      },
    }

    expect(reasons(document).join('\n')).toContain('batch<Action> 暂不提供')
  })

  it('复合动作不能用来掩盖错误顺序', () => {
    const document = validDocument()
    const template = document.paths['/user/setting/list/{userId}']!.post as Record<string, unknown>
    document.paths = {
      '/user/list': {
        post: {
          ...template,
          operationId: 'getUserList',
          parameters: [],
        },
      },
    }

    expect(reasons(document).join('\n')).toContain('operationId 动作家族必须与 path action "list" 一致')
  })

  it('无 path 参数时最后一个静态段也必须是动作', () => {
    const document = validDocument()
    document.paths = {
      '/dashboard/overview': document.paths['/user/setting/list/{userId}'],
    }
    const operation = document.paths['/dashboard/overview']!.post as Record<string, unknown>
    operation.operationId = 'getDashboardOverview'
    operation.parameters = []

    expect(reasons(document).join('\n')).toContain('operationId 动作家族必须与 path action "overview" 一致')
  })

  it('User operationId 与 /user path 双向一致', () => {
    const document = validDocument()
    document.paths = {
      '/message/query': document.paths['/user/setting/list/{userId}'],
    }
    const operation = document.paths['/message/query']!.post as Record<string, unknown>
    operation.operationId = 'querySelfUserMessage'
    operation.parameters = []

    expect(reasons(document).join('\n')).toContain('operationId 声明 User 归属，path 必须包含 /user 归属段')
  })

  it('多个 path 参数按 path 占位符顺序校验，不依赖 OpenAPI parameters 数组顺序', () => {
    const document = validDocument()
    document.paths['/user/subscription/cancel/{userId}/{subscriptionId}'] = {
      post: {
        operationId: 'cancelAnyUserSubscription',
        summary: '取消指定用户订阅',
        description: '取消指定用户订阅',
        tags: ['订阅管理'],
        'x-roles': ['expense/finance'],
        parameters: [
          { name: 'subscriptionId', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'userId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: '成功' },
        },
      },
    }

    expect(reasons(document)).toEqual([])
  })

  it('参数、请求体和响应结构不完整时阻断', () => {
    const document = validDocument()
    const operation = document.paths['/user/setting/list/{userId}']!.post as Record<string, unknown>
    operation.parameters = [{ name: '', in: 'query' }]
    operation.requestBody = { required: true, content: {} }
    operation.responses = {
      '200': {
        content: {
          'application/json': {},
        },
      },
    }

    const text = reasons(document).join('\n')
    expect(text).toContain('OpenAPI 参数必须声明非空 name 与 in')
    expect(text).toContain('requestBody.content 必须至少声明一种媒体类型')
    expect(text).toContain('response 200 必须声明非空 description')
    expect(text).toContain('response 200.content.application/json.schema 必须声明对象')
  })

  it('operation 文案、角色和响应缺失时阻断', () => {
    const document = validDocument()
    const operation = document.paths['/user/setting/list/{userId}']!.post as Record<string, unknown>
    delete operation.summary
    delete operation.description
    operation.tags = []
    operation['x-roles'] = 'notice/admin'
    delete operation.responses

    const text = reasons(document).join('\n')
    expect(text).toContain('summary 必须是非空字符串')
    expect(text).toContain('description 必须是非空字符串')
    expect(text).toContain('tags 必须是非空字符串数组')
    expect(text).toContain('x-roles 必须是角色 key 字符串数组')
    expect(text).toContain('responses 至少需要声明一个响应状态')
  })

  it('空 operation 集合和重复 operationId 阻断', () => {
    expect(reasons({ ...validDocument(), paths: {} }).join('\n')).toContain('至少需要声明一个 HTTP operation')

    const duplicate = validDocument()
    duplicate.paths['/user/setting/get/{userId}'] = {
      post: {
        ...(duplicate.paths['/user/setting/list/{userId}']!.post as Record<string, unknown>),
        operationId: 'listAnyUserSetting',
      },
    }
    expect(reasons(duplicate).join('\n')).toContain('operationId 重复 2 次')
  })

  it('assertPermissionOpenApi 一次返回全部可定位问题', () => {
    const document = validDocument()
    document['x-service'] = 'account'
    const operation = document.paths['/user/setting/list/{userId}']!.post as Record<string, unknown>
    delete operation.summary

    expect(() => assertPermissionOpenApi(document, { expectedService: 'notice' })).toThrow(/x-service/)
    expect(() => assertPermissionOpenApi(document, { expectedService: 'notice' })).toThrow(/summary/)
  })
})
