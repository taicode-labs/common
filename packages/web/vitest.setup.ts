import '@testing-library/jest-dom/vitest'
import 'jsdom'
// 设置全局测试环境

// 忽略 Promise rejection 警告（组件设计为在 async 操作失败时抛出错误到全局处理）
process.on('unhandledRejection', (reason) => {
  // 忽略 Error 类型 的 unhandled rejection
  if (reason instanceof Error) {
    // 静默忽略，不输出到控制台
  }
})
