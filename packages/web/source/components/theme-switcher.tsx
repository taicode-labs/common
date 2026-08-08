import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

import { Button } from './button.js'

type Theme = 'light' | 'dark'

export interface ThemeSwitcherProps {
  toLightLabel?: string
  toDarkLabel?: string
}

export function ThemeSwitcher(props: ThemeSwitcherProps) {
  const { toLightLabel = 'Switch to light mode', toDarkLabel = 'Switch to dark mode' } = props
  const [theme, setTheme] = useState<Theme>(() => {
    const savedTheme = localStorage.getItem('theme')
    if (savedTheme === 'dark' || savedTheme === 'light') return savedTheme
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('theme', theme)
  }, [theme])

  const label = theme === 'dark' ? toLightLabel : toDarkLabel

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={() => setTheme(current => current === 'light' ? 'dark' : 'light')}
      aria-label={label}
      title={label}
    >
      {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  )
}
