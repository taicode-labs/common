import { mountWebApp } from '@taicode/common-web/core'

import { app } from './app.js'
import { readEnv } from './env.js'
import './styles.css'

import type { AppEnv } from './env.js'
import type { WebApp } from '@taicode/common-web/core'

const container = document.getElementById('root')
if (container === null) throw new Error('demo 缺少 #root 容器')

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

void mountWebApp(app, { container, env: readEnv() })
  .then((mount) => {
    console.info('[demo] 模块装配完成')

    if (!import.meta.hot) return

    // 页面 / service / client / shell / routes 的改动都会冒泡到 app 模块：
    // 原地重新装配、替换 React 树，浏览器不整页刷新。
    import.meta.hot.accept('./app.js', (next) => {
      const nextApp = next?.app as WebApp<AppEnv> | undefined
      if (nextApp === undefined) return
      mount.update(nextApp).catch((cause: unknown) => {
        console.error('[demo] 热更新失败，保留当前应用', cause)
      })
    })

    // 入口自身改动时先卸干净，避免在同一个容器上叠出第二棵 React 树。
    import.meta.hot.dispose(() => { void mount.unmount() })
    import.meta.hot.accept()
  })
  .catch((cause: unknown) => {
    container.textContent = `启动失败：${describe(cause)}`
    console.error(cause)
  })
