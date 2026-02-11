import { createContext, useContext } from 'react'

/**
 * 登录上下文值
 */
interface SigninContextValue {
  signin: () => Promise<void>
}

export const SigninContext = createContext<SigninContextValue | null>(null)

/**
 * 使用登录上下文
 * 用于在任何子组件中调用登录方法
 */
export function useSignin() {
  const context = useContext(SigninContext)
  if (!context) {
    throw new Error('useSigninContext must be used within SigninDialogProvider')
  }
  return context
}
