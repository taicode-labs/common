import { describe, expect, it } from 'vitest'

import { extractPermissionCatalog } from './permission-apis.js'

const spec = {
  paths: {
    '/users': {
      get: {
        operationId: 'listUser',
        summary: '列出用户',
        description: '分页列出用户',
        tags: ['users'],
        'x-roles': ['demo/basic', 'demo/basic', '', 42],
        parameters: [
          { name: 'page', in: 'query', required: false, schema: { type: 'number' } },
          { name: 'X-Trace-Id', in: 'header', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ListRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { total: { type: 'number' }, list: { type: 'array' } } },
              },
            },
          },
        },
      },
      post: {
        operationId: 'createUser',
        summary: '创建用户',
        'x-roles': 'demo/basic',
        responses: { '200': { description: 'OK' } },
      },
    },
    '/health': {
      get: { summary: '没有 operationId 的操作被跳过' },
    },
  },
  components: {
    schemas: {
      ListRequest: {
        type: 'object',
        required: ['enabled'],
        properties: {
          keyword: { type: 'string' },
          enabled: { type: 'boolean' },
        },
      },
    },
  },
}

describe('extractPermissionCatalog', () => {
  it('按 path / method 顺序提取操作，只做结构搬运', () => {
    const { apis } = extractPermissionCatalog(spec)

    expect(apis).toEqual([
      {
        operationId: 'listUser',
        method: 'GET',
        path: '/users',
        summary: '列出用户',
        description: '分页列出用户',
        tags: ['users'],
        permissions: ['demo/basic'],
        pathParameters: [],
        queryParameters: [{ name: 'page', location: 'query', required: false, schema: { type: 'number' } }],
        headerParameters: [{ name: 'X-Trace-Id', location: 'header', required: true, schema: { type: 'string' } }],
        cookieParameters: [],
        requestBody: {
          required: true,
          content: [{
            contentType: 'application/json',
            schema: { $ref: '#/components/schemas/ListRequest' },
            variables: [
              { name: 'keyword', required: false, schema: { type: 'string' } },
              { name: 'enabled', required: true, schema: { type: 'boolean' } },
            ],
          }],
        },
        responses: [{
          status: '200',
          description: 'OK',
          content: [{
            contentType: 'application/json',
            schema: { type: 'object', properties: { total: { type: 'number' }, list: { type: 'array' } } },
            variables: [
              { name: 'total', required: false, schema: { type: 'number' } },
              { name: 'list', required: false, schema: { type: 'array' } },
            ],
          }],
        }],
      },
      {
        operationId: 'createUser',
        method: 'POST',
        path: '/users',
        summary: '创建用户',
        description: '',
        tags: [],
        permissions: [],
        pathParameters: [],
        queryParameters: [],
        headerParameters: [],
        cookieParameters: [],
        requestBody: null,
        responses: [{ status: '200', description: 'OK', content: [] }],
      },
    ])
  })

  it('缺少 paths / 空文档 → 空目录', () => {
    expect(extractPermissionCatalog(undefined)).toEqual({ apis: [] })
    expect(extractPermissionCatalog({})).toEqual({ apis: [] })
  })

  it('没有 operationId 的操作被跳过', () => {
    const operationIds = extractPermissionCatalog(spec).apis.map((item) => item.operationId)

    expect(operationIds).not.toContain(undefined)
    expect(operationIds).toHaveLength(2)
  })

  it('数组请求体取 items 的顶层变量，并解析本地 $ref', () => {
    const { apis } = extractPermissionCatalog({
      paths: {
        '/message/send': {
          post: {
            operationId: 'sendMessage',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: { type: 'array', items: { $ref: '#/components/schemas/SendMessageInput' } },
                },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
      components: {
        schemas: {
          SendMessageInput: {
            type: 'object',
            required: ['title'],
            properties: {
              title: { type: 'string' },
              receiver: { $ref: '#/components/schemas/Receiver' },
            },
          },
          Receiver: {
            type: 'object',
            properties: {
              userId: { type: 'string', format: 'uuid' },
            },
          },
        },
      },
    })

    expect(apis[0]?.requestBody?.content[0]?.variables).toEqual([
      { name: 'title', required: true, schema: { type: 'string' } },
      {
        name: 'receiver',
        required: false,
        schema: {
          type: 'object',
          properties: {
            userId: { type: 'string', format: 'uuid' },
          },
        },
      },
    ])
  })
})
