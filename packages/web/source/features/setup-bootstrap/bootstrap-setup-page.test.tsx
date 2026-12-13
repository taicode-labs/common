import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { BootstrapSetupPage } from './bootstrap-setup-page.js'

import type { ComponentProps } from 'react'

function renderPage(props: ComponentProps<typeof BootstrapSetupPage>) {
  return render(<BootstrapSetupPage headerActions={null} {...props} />)
}

function fillValidForm(): void {
  fireEvent.change(screen.getByLabelText('管理员用户名'), { target: { value: 'admin' } })
  fireEvent.change(screen.getByLabelText('管理员密码'), { target: { value: '123456' } })
  fireEvent.change(screen.getByLabelText('确认密码'), { target: { value: '123456' } })
}

describe('BootstrapSetupPage', () => {
  it('blocks submit and marks required fields', () => {
    const submit = vi.fn()
    renderPage({ submit })

    fireEvent.click(screen.getByRole('button', { name: '完成初始化' }))

    expect(screen.getByText('管理员用户名不能为空')).toBeInTheDocument()
    expect(screen.getByText('密码至少 6 位')).toBeInTheDocument()
    expect(screen.getByText('请确认密码')).toBeInTheDocument()
    expect(submit).not.toHaveBeenCalled()
  })

  it('validates minimum password length', () => {
    const submit = vi.fn()
    renderPage({ submit, minPasswordLength: 8 })

    fireEvent.change(screen.getByLabelText('管理员用户名'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText('管理员密码'), { target: { value: '123456' } })
    fireEvent.change(screen.getByLabelText('确认密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '完成初始化' }))

    expect(screen.getByText('密码至少 8 位')).toBeInTheDocument()
    expect(submit).not.toHaveBeenCalled()
  })

  it('rejects mismatched passwords', () => {
    const submit = vi.fn()
    renderPage({ submit })

    fireEvent.change(screen.getByLabelText('管理员用户名'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText('管理员密码'), { target: { value: '123456' } })
    fireEvent.change(screen.getByLabelText('确认密码'), { target: { value: '654321' } })
    fireEvent.click(screen.getByRole('button', { name: '完成初始化' }))

    expect(screen.getByText('两次输入的密码不一致')).toBeInTheDocument()
    expect(submit).not.toHaveBeenCalled()
  })

  it('submits only username and password, then calls onSuccess', async () => {
    const submit = vi.fn(async () => {})
    const onSuccess = vi.fn()
    renderPage({ submit, onSuccess })

    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: '完成初始化' }))

    await waitFor(() => {
      expect(submit).toHaveBeenCalledWith({
        adminUsername: 'admin',
        adminPassword: '123456',
      })
    })
    expect(onSuccess).toHaveBeenCalledWith({
      adminUsername: 'admin',
      adminPassword: '123456',
    })
  })

  it('shows submit errors, calls onError and re-enables the form', async () => {
    const submit = vi.fn(async () => {
      throw new Error('服务暂不可用')
    })
    const onError = vi.fn()
    renderPage({ submit, onError })

    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: '完成初始化' }))

    expect(await screen.findByText('服务暂不可用')).toBeInTheDocument()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '完成初始化' })).toBeEnabled()
  })

  it('locks the form while submitting', async () => {
    let resolve: () => void = () => {}
    const submit = vi.fn(() => new Promise<void>((done) => {
      resolve = done
    }))
    renderPage({ submit })

    fillValidForm()
    fireEvent.click(screen.getByRole('button', { name: '完成初始化' }))

    expect(await screen.findByRole('button', { name: '初始化中…' })).toBeDisabled()
    expect(screen.getByLabelText('管理员用户名')).toBeDisabled()

    resolve()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '完成初始化' })).toBeEnabled()
    })
  })
})
