import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { LoadingButton } from './index.js'

beforeEach(() => {
  // 抑制 React Error Boundary 抛出的预期错误（组件在 Promise rejection 后会 throw）
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('LoadingButton', () => {
  describe('基础功能', () => {
    it('应该渲染按钮和子元素', () => {
      render(<LoadingButton>点击我</LoadingButton>)
      expect(screen.getByRole('button')).toHaveTextContent('点击我')
    })

    it('应该支持 disabled 属性', () => {
      render(<LoadingButton disabled>点击我</LoadingButton>)
      expect(screen.getByRole('button')).toBeDisabled()
    })

    it('应该应用自定义 className', () => {
      render(<LoadingButton className="custom-class">点击我</LoadingButton>)
      expect(screen.getByRole('button')).toHaveClass('custom-class')
    })
  })

  describe('同步点击', () => {
    it('应该处理同步点击事件', () => {
      const handleClick = vi.fn()
      render(<LoadingButton onClick={handleClick}>点击我</LoadingButton>)
      
      fireEvent.click(screen.getByRole('button'))
      expect(handleClick).toHaveBeenCalledTimes(1)
    })

    it('同步操作不应该显示 loading', () => {
      const handleClick = vi.fn()
      render(<LoadingButton onClick={handleClick}>点击我</LoadingButton>)
      
      fireEvent.click(screen.getByRole('button'))
      expect(screen.queryByRole('button')).toHaveTextContent('点击我')
    })
  })

  describe('异步点击', () => {
    it('应该在异步操作期间显示 loading', async () => {
      const handleClick = vi.fn(async () => {
        await new Promise(resolve => setTimeout(resolve, 100))
      })

      render(<LoadingButton onClick={handleClick}>保存</LoadingButton>)
      const button = screen.getByRole('button')

      fireEvent.click(button)

      // 应该立即显示 loading
      await waitFor(() => {
        expect(button).toBeDisabled()
      })

      // 等待异步操作完成
      await waitFor(() => {
        expect(button).not.toBeDisabled()
      }, { timeout: 200 })
    })

    it('异步操作完成后应该恢复正常状态', async () => {
      let resolve: () => void
      const promise = new Promise<void>(r => { resolve = r })
      const handleClick = vi.fn(() => promise)

      render(<LoadingButton onClick={handleClick}>保存</LoadingButton>)
      const button = screen.getByRole('button')

      fireEvent.click(button)

      // loading 状态
      await waitFor(() => {
        expect(button).toBeDisabled()
      })

      // 完成异步操作
      resolve!()

      // 恢复正常
      await waitFor(() => {
        expect(button).not.toBeDisabled()
      })
    })

    it('异步操作失败后应该恢复正常状态', async () => {
      const handleClick = vi.fn(async () => {
        await new Promise((_, reject) => setTimeout(() => reject(new Error('失败')), 200))
      })

      render(<LoadingButton onClick={handleClick}>保存</LoadingButton>)
      const button = screen.getByRole('button')

      fireEvent.click(button)

      // loading 状态
      await waitFor(() => {
        expect(button).toBeDisabled()
      })

      // 等待失败并恢复（200ms rejection + buffer）
      try {
        await new Promise(resolve => setTimeout(resolve, 300))
      } catch {}

      // 按钮应该恢复正常
      expect(button).not.toBeDisabled()
    })
  })

  describe('手动控制 loading', () => {
    it('应该支持外部控制 loading 状态', () => {
      const { rerender } = render(
        <LoadingButton loading={false}>保存</LoadingButton>
      )
      
      expect(screen.getByRole('button')).not.toBeDisabled()

      rerender(<LoadingButton loading={true}>保存</LoadingButton>)
      expect(screen.getByRole('button')).toBeDisabled()
    })

    it('外部 loading 状态应该优先于内部状态', async () => {
      const handleClick = vi.fn(async () => {
        await new Promise(resolve => setTimeout(resolve, 100))
      })

      render(
        <LoadingButton loading={true} onClick={handleClick}>
          保存
        </LoadingButton>
      )
      
      const button = screen.getByRole('button')
      
      // 外部 loading 为 true，应该禁用
      expect(button).toBeDisabled()
      
      // 点击不应该触发
      fireEvent.click(button)
      expect(handleClick).not.toHaveBeenCalled()
    })
  })

  describe('loading 显示定制', () => {
    it('应该显示自定义 loadingText', async () => {
      const handleClick = vi.fn(async () => {
        await new Promise(resolve => setTimeout(resolve, 50))
      })

      render(
        <LoadingButton loadingText="处理中..." onClick={handleClick}>
          保存
        </LoadingButton>
      )

      fireEvent.click(screen.getByRole('button'))

      await waitFor(() => {
        expect(screen.getByText('处理中...')).toBeInTheDocument()
      })
    })

    it('应该显示自定义 loadingIcon', async () => {
      const handleClick = vi.fn(async () => {
        await new Promise(resolve => setTimeout(resolve, 50))
      })

      render(
        <LoadingButton 
          loadingIcon={<span data-testid="custom-icon">⏳</span>}
          onClick={handleClick}
        >
          保存
        </LoadingButton>
      )

      fireEvent.click(screen.getByRole('button'))

      await waitFor(() => {
        expect(screen.getByTestId('custom-icon')).toBeInTheDocument()
      })
    })
  })

  describe('多态组件 (as prop)', () => {
    it('应该渲染为自定义组件', () => {
      const CustomButton = ({ children, ...props }: any) => (
        <button data-testid="custom-button" {...props}>
          {children}
        </button>
      )

      render(
        <LoadingButton as={CustomButton}>点击我</LoadingButton>
      )

      expect(screen.getByTestId('custom-button')).toBeInTheDocument()
    })

    it('应该渲染为 anchor 标签', () => {
      render(
        <LoadingButton as="a" href="#">
          链接
        </LoadingButton>
      )

      const link = screen.getByText('链接')
      expect(link.tagName).toBe('A')
    })

    it('自定义组件应该保留其 props', () => {
      render(
        <LoadingButton as="a" href="https://example.com" target="_blank">
          链接
        </LoadingButton>
      )

      const link = screen.getByText('链接')
      expect(link).toHaveAttribute('href', 'https://example.com')
      expect(link).toHaveAttribute('target', '_blank')
    })
  })

  describe('禁用状态', () => {
    it('禁用时不应该触发点击', () => {
      const handleClick = vi.fn()
      render(<LoadingButton disabled onClick={handleClick}>点击我</LoadingButton>)
      
      fireEvent.click(screen.getByRole('button'))
      expect(handleClick).not.toHaveBeenCalled()
    })

    it('loading 时不应该触发点击', async () => {
      const handleClick = vi.fn(async () => {
        await new Promise(resolve => setTimeout(resolve, 100))
      })

      render(<LoadingButton onClick={handleClick}>保存</LoadingButton>)
      const button = screen.getByRole('button')

      // 第一次点击
      fireEvent.click(button)
      expect(handleClick).toHaveBeenCalledTimes(1)

      // loading 期间再次点击
      fireEvent.click(button)
      fireEvent.click(button)
      
      // 不应该再次触发
      expect(handleClick).toHaveBeenCalledTimes(1)

      // 等待完成
      await waitFor(() => {
        expect(button).not.toBeDisabled()
      }, { timeout: 150 })
    })
  })

  describe('默认样式', () => {
    it('使用默认 button 时应该应用默认样式', () => {
      render(<LoadingButton>点击我</LoadingButton>)
      const button = screen.getByRole('button')
      
      // 检查是否包含默认样式类
      expect(button.className).toContain('inline-flex')
      expect(button.className).toContain('bg-[var(--primary)]')
    })

    it('使用 as prop 时不应该应用默认样式', () => {
      render(<LoadingButton as="a">链接</LoadingButton>)
      const link = screen.getByText('链接')
      
      // 不应该包含默认 button 样式
      expect(link.className).not.toContain('bg-primary')
    })
  })
})
