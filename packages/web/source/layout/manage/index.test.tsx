import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ManageContent, ManageToolbar, ManageToolbarRegion } from './index.js'

describe('ManageContent toolbar portal', () => {
  it('把子页面的操作上送到页面 toolbar', async () => {
    render(
      <ManageContent title="用户管理">
        <ManageToolbar>
          <button type="button">新建用户</button>
        </ManageToolbar>
        <p>用户列表</p>
      </ManageContent>
    )

    expect(await screen.findByRole('button', { name: '新建用户' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '用户管理', level: 1 })).toHaveClass('sr-only')
  })

  it('局部 toolbar 区域接管其子树的页面操作', async () => {
    render(
      <ManageContent title="用户详情">
        <ManageToolbarRegion>
          <ManageToolbar>
            <button type="button">刷新详情</button>
          </ManageToolbar>
          <p>详情内容</p>
        </ManageToolbarRegion>
      </ManageContent>
    )

    const action = await screen.findByRole('button', { name: '刷新详情' })
    expect(action.parentElement).toHaveAttribute('class', expect.stringContaining('justify-end'))
  })
})
