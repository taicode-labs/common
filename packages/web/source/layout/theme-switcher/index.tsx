import { useState, useEffect } from 'react'
import { Moon, Sun } from 'lucide-react'

import { Button } from '../../components/ui/button.js'

type Theme = 'light' | 'dark'

interface ThemeSwitcherProps {
  /**
   * 切换为亮色时的文案标签
   */
  toLightLabel?: string
  /**
   * 切换为暗色时的文案标签
   */
  toDarkLabel?: string
}

export function ThemeSwitcher(props: ThemeSwitcherProps) {
  const { toLightLabel = 'Switch to light mode', toDarkLabel = 'Switch to dark mode' } = props
  const [theme, setTheme] = useState<Theme>(() => {
    // 从 localStorage 读取主题设置
    const savedTheme = localStorage.getItem('theme')
    if (savedTheme === 'dark' || savedTheme === 'light') {
      return savedTheme
    }
    // 检测系统主题偏好
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark'
    }
    return 'light'
  })

  // 应用主题到 DOM
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
    localStorage.setItem('theme', theme)
  }, [theme])

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))
  }

  const label = theme === 'dark' ? toLightLabel : toDarkLabel

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
    >
      {theme === 'dark' ? (
        <Sun className="size-4" />
      ) : (
        <Moon className="size-4" />
      )}
    </Button>
  )
}
