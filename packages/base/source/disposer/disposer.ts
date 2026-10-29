import { logger } from '../logger/index.js'

type CleanupFunction = () => unknown | Promise<unknown>

export class Disposer {
  private cleanupFunctions: CleanupFunction[] = []

  // 添加清理函数
  add(cleanupFn: CleanupFunction): void {
    this.cleanupFunctions.push(cleanupFn)
  }

  // 执行所有清理函数（LIFO：后注册的先执行）
  async dispose(): Promise<void> {
    const cleanupFunctions = this.cleanupFunctions
    this.cleanupFunctions = []

    // 后创建的东西依赖先创建的，必须**后**销毁：逆注册序执行
    for (const cleanupFn of [...cleanupFunctions].reverse()) {
      try {
        await cleanupFn()
      } catch (error) {
        logger.error('Error during cleanup:', error)
      }
    }
  }
}
