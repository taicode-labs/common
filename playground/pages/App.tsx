import { useState } from 'react'
import { SidebarLayout } from '@taicode/common-web/catalyst/sidebar-layout'
import { Navbar, NavbarSection, NavbarSpacer } from '@taicode/common-web/catalyst/navbar'
import {
  Sidebar,
  SidebarBody,
  SidebarSection,
  SidebarItem,
  SidebarLabel,
  SidebarHeading,
} from '@taicode/common-web/catalyst/sidebar'
import { Text } from '@taicode/common-web/catalyst/text'
import { Heading } from '@taicode/common-web/catalyst/heading'
import { Divider } from '@taicode/common-web/catalyst/divider'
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
  icon: React.ReactNode
  children?: Array<{ id: string; label: string }>
}

// Navigation 组件
interface NavigationProps {
  items: NavItem[]
  activeId: string
  onNavigate: (id: string) => void
}

function Navigation({ items, activeId, onNavigate }: NavigationProps) {
  return (
    <Sidebar>
      <SidebarBody>
        {items.map((item) => {
          if (item.children) {
            return (
              <SidebarSection key={item.id}>
                <SidebarHeading>{item.label}</SidebarHeading>
                {item.children.map((child) => (
                  <SidebarItem
                    key={child.id}
                    current={activeId === child.id}
                    onClick={() => onNavigate(child.id)}
                  >
                    <SidebarLabel>{child.label}</SidebarLabel>
                  </SidebarItem>
                ))}
              </SidebarSection>
            )
          }
          return (
            <SidebarItem
              key={item.id}
              current={activeId === item.id}
              onClick={() => onNavigate(item.id)}
            >
              <SidebarLabel>
                <div className="flex items-center gap-2">
                  {item.icon}
                  <span>{item.label}</span>
                </div>
              </SidebarLabel>
            </SidebarItem>
          )
        })}
      </SidebarBody>
    </Sidebar>
  )
}

// Layout 组件
interface PageHeaderProps {
  title: string
  description: string
}

export function PageHeader({ title, description }: PageHeaderProps) {
  return (
    <div className="mb-8">
      <Heading>{title}</Heading>
      <Text className="mt-2">{description}</Text>
      <Divider className="mt-6" />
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
      <Heading level={2} className="mb-4">
        {title}
      </Heading>
      {description && (
        <Text className="mb-4">{description}</Text>
      )}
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
    <div className={`rounded-lg border border-zinc-950/10 bg-white dark:border-white/10 dark:bg-zinc-900 ${className}`}>
      {title && (
        <div className="border-b border-zinc-950/10 px-6 py-3 dark:border-white/10">
          <Text className="font-medium">{title}</Text>
        </div>
      )}
      <div className="p-6">
        {children}
      </div>
    </div>
  )
}

// 导航菜单配置
const navigationItems: NavItem[] = [
  { id: 'home', label: '首页', icon: <HomeIcon /> },
  { id: 'toaster', label: 'Toaster 提示', icon: <BellAlertIcon /> },
  { id: 'signin', label: 'Signin 登录', icon: <ArrowRightOnRectangleIcon /> },
  { id: 'loading-button', label: 'LoadingButton 按钮', icon: <BellAlertIcon /> },
]

export function App() {
  const [activePage, setActivePage] = useState('home')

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
    <SidebarLayout
      navbar={
        <Navbar>
          <NavbarSection>
            <span className="text-sm font-semibold text-zinc-950 dark:text-white">
              @taicode/common-web Playground
            </span>
          </NavbarSection>
          <NavbarSpacer />
        </Navbar>
      }
      sidebar={
        <Navigation
          items={navigationItems}
          activeId={activePage}
          onNavigate={setActivePage}
        />
      }
    >
      {renderPage()}
    </SidebarLayout>
  )
}
