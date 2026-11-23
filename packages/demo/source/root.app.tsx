import { defineWebModule } from '@taicode/common-web/module'

import { router } from './router.js'
import { Shell } from './shell.js'

import type { ReactElement } from 'react'

/** 唯一的根模块：值就是要挂载的元素，页面内容由 router 决定 */
export const root = defineWebModule<'react:app', 'root', ReactElement, [typeof router]>('react:app', {
  name: 'root',
  uses: [router],
  create: ({ routers }) => <Shell router={routers.router} />,
})
