import { useState } from 'react'
import { HomeIcon, BellAlertIcon, ArrowRightOnRectangleIcon } from '@heroicons/react/20/solid'

// 导入页面组件
import { HomePage } from './home'

// Toaster 示例
import { ToasterDemo } from './toaster/ToasterDemo'

// Signin 示例
import { SigninDemo } from './signin/SigninDemo'

// LoadingButton 示例
import { LoadingButtonDemo } from './loading-button/LoadingButtonDemo'

// 定义导航项类型
interface NavItem {
  id: string
  label: string
  icon: React.ComponentType<{ className?: string }>
}

// 导航菜单配置
const navigationItems: NavItem[] = [
  { id: 'home', label: '首页', icon: HomeIcon },
  { id: 'toaster', label: 'Toaster 提示', icon: BellAlertIcon },
  { id: 'signin', label: 'Signin 登录', icon: ArrowRightOnRectangleIcon },
  { id: 'loading-button', label: 'LoadingButton 按钮', icon: BellAlertIcon },
]

// Layout 辅助组件
interface PageHeaderProps {
  title: string
  description: string
}

export function PageHeader({ title, description }: PageHeaderProps) {
  return (
    <div className="mb-8 border-b border-border pb-6">
      <h1 className="text-3xl font-bold text-foreground">{title}</h1>
      <p className="mt-2 text-muted-foreground">{description}</p>
    </div>
  )
}

interface SectionProps {
  title: string
  description?: string
  children: React.ReactNode
}

export function Section({ title, description, children }: SectionProps) {
  return (
    <div className="mb-12">
      <h2 className="mb-4 text-2xl font-semibold text-foreground">{title}</h2>
      {description && <p className="mb-4 text-muted-foreground">{description}</p>}
      {children}
    </div>
  )
}

interface DemoBoxProps {
  title?: string
  children: React.ReactNode
  className?: string
}

export function DemoBox({ title, children, className = '' }: DemoBoxProps) {
  return (
    <div className={`rounded-[var(--radius)] border border-border bg-card ${className}`}>
      {title && (
        <div className="border-b border-border px-6 py-3">
          <p className="font-medium text-card-foreground">{title}</p>
        </div>
      )}
      <div className="p-6">{children}</div>
    </div>
  )
}

export function App() {
  const [activePage, setActivePage] = useState('signin')
  const [sidebarOpen, setSidebarOpen] = useState(true)

  // 根据 activePage 渲染对应的页面组件
  const renderPage = () => {
    switch (activePage) {
      case 'home':
        return <HomePage />
      case 'toaster':
        return <ToasterDemo />
      case 'signin':
        return <SigninDemo />
      case 'loading-button':
        return <LoadingButtonDemo />
      default:
        return <HomePage />
    }
  }

  return (
    <div className="flex h-screen bg-background">
      {/* Sidebar */}
      <aside 
        className={`
          flex flex-col border-r border-border bg-card transition-all duration-300
          ${sidebarOpen ? 'w-64' : 'w-16'}
        `}
      >
        {/* Header */}
        <div className="flex h-16 items-center justify-between border-b border-border px-4">
          {sidebarOpen && (
            <span className="text-sm font-semibold text-foreground">
              @taicode/common-web
            </span>
          )}
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="rounded-md p-1.5 hover:bg-accent"
          >
            <svg 
              className={`size-5 text-foreground transition-transform ${!sidebarOpen ? 'rotate-180' : ''}`}
              fill="none" 
              viewBox="0 0 24 24" 
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
            </svg>
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 p-4">
          {navigationItems.map((item) => {
            const Icon = item.icon
            const isActive = activePage === item.id
            
            return (
              <button
                key={item.id}
                onClick={() => setActivePage(item.id)}
                className={`
                  flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors
                  ${isActive 
                    ? 'bg-primary text-primary-foreground' 
                    : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                  }
                `}
              >
                <Icon className="size-5 flex-shrink-0" />
                {sidebarOpen && <span>{item.label}</span>}
              </button>
            )
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-auto">
        {renderPage()}
      </main>
    </div>
  )
}
