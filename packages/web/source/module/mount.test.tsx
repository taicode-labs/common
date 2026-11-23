import { act } from '@testing-library/react'
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'

import { defineWebApp } from './app.js'
import { defineWebModule } from './define.js'
import { mountWebApp } from './mount.js'

import type { ReactElement } from 'react'

describe('mountWebApp', () => {
  it('挂载 react:app 的元素，卸载时逆序释放模块', async () => {
    const seen: string[] = []
    const root = defineWebModule<'react:app', 'root', ReactElement, []>('react:app', {
      name: 'root',
      create: () => createElement('main', null, 'hello web module'),
      dispose: () => { seen.push('dispose root') },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWebApp({ app: root }), { container, env: {} }))

    expect(container.textContent).toBe('hello web module')

    await act(async () => { await mount.unmount() })

    expect(container.textContent).toBe('')
    expect(seen).toEqual(['dispose root'])
  })

  it('重复 unmount 无副作用', async () => {
    const seen: string[] = []
    const root = defineWebModule<'react:app', 'root', ReactElement, []>('react:app', {
      name: 'root',
      create: () => createElement('div'),
      dispose: () => { seen.push('dispose root') },
    })

    const mount = await act(async () => mountWebApp(defineWebApp({ app: root }), { container: document.createElement('div'), env: {} }))

    await act(async () => { await mount.unmount() })
    await mount.unmount()

    expect(seen).toEqual(['dispose root'])
  })

  it('startWebApp 失败时不建立根、容器保持为空', async () => {
    const broken = defineWebModule<'react:app', 'root', ReactElement, []>('react:app', {
      name: 'root',
      create: () => { throw new Error('boom') },
    })

    const container = document.createElement('div')

    await expect(mountWebApp(defineWebApp({ app: broken }), { container, env: {} })).rejects.toThrow('react:app:root 的 create 失败：boom')
    expect(container.innerHTML).toBe('')
  })
})
