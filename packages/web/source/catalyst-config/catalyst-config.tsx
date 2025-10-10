import React, { createContext, useContext } from 'react'

// Catalyst 配置接口
export interface CatalystConfig {
  link?: {
    forceAs?: React.ElementType
    defaultAs?: React.ElementType
  }
}

// 默认配置
const defaultConfig: CatalystConfig = {}

// Context
const CatalystContext = createContext<CatalystConfig>(defaultConfig)

// Provider 组件
export interface CatalystConfigProviderProps {
  children: React.ReactNode
  config?: Partial<CatalystConfig>
}

export function CatalystConfig({ children, config = {} }: CatalystConfigProviderProps) {
  const mergedConfig = { ...defaultConfig, ...config }

  return (
    <CatalystContext.Provider value={mergedConfig}>
      {children}
    </CatalystContext.Provider>
  )
}

// Hook 用于获取配置
export function useCatalystConfig(): CatalystConfig {
  return useContext(CatalystContext)
}
