import { mountWebApp } from '@taicode/common-web/module'

import { app } from './app.js'
import { readEnv } from './env.js'
import './styles.css'

const container = document.getElementById('root')
if (container === null) throw new Error('demo 缺少 #root 容器')

mountWebApp(app, { container, env: readEnv() })
  .then((mount) => {
    console.info('[demo] 模块装配完成')
    if (import.meta.hot) {
      import.meta.hot.dispose(() => { void mount.unmount() })
    }
  })
  .catch((cause: unknown) => {
    const message = cause instanceof Error ? cause.message : String(cause)
    container.textContent = `启动失败：${message}`
    console.error(cause)
  })
