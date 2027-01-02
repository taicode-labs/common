import type { RouterRoleDefinition } from '@taicode/common-server'

export const roles = [{
  key: 'todo-demo/user',
  name: '演示用户',
  description: '可以创建 / 完成 / 删除待办',
  global: false,
}] as const satisfies readonly RouterRoleDefinition[]
