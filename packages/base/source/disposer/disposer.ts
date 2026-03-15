import { logger } from '../logger/index.js'

type CleanupFunction = () => unknown | Promise<unknown>

export class Disposer {
  private cleanupFunctions: CleanupFunction[] = []

  // 添加清理函数
  addDisposer(cleanupFn: CleanupFunction): void {
    this.cleanupFunctions.push(cleanupFn)
  }

  // 执行所有清理函数
  async dispose(): Promise<void> {
    const cleanupFunctions = this.cleanupFunctions
    this.cleanupFunctions = []

    for (const cleanupFn of cleanupFunctions) {
      try {
        await cleanupFn()
      } catch (error) {
        logger.error('Error during cleanup:', error)
      }
    }
  }
}
