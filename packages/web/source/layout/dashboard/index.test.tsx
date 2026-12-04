import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { DashboardContent, DashboardToolbar, DashboardToolbarRegion } from './index.js'

describe('DashboardContent toolbar portal', () => {
  it('把子页面的操作上送到页面 toolbar', async () => {
    render(
      <DashboardContent title="用户管理">
        <DashboardToolbar>
          <button type="button">新建用户</button>
        </DashboardToolbar>
        <p>用户列表</p>
      </DashboardContent>
    )

    expect(await screen.findByRole('button', { name: '新建用户' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '用户管理', level: 1 })).toHaveClass('sr-only')
  })

  it('局部 toolbar 区域接管其子树的页面操作', async () => {
    render(
      <DashboardContent title="用户详情">
        <DashboardToolbarRegion>
          <DashboardToolbar>
            <button type="button">刷新详情</button>
          </DashboardToolbar>
          <p>详情内容</p>
        </DashboardToolbarRegion>
      </DashboardContent>
    )

    const action = await screen.findByRole('button', { name: '刷新详情' })
    expect(action.parentElement).toHaveAttribute('class', expect.stringContaining('justify-end'))
  })
})
