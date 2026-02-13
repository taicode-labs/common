import { logger } from '../logger/index.js'

export class Disposer {
  private cleanupFunctions: (() => unknown)[] = [];

  // 添加清理函数
  addDisposer(cleanupFn: () => unknown): void {
    this.cleanupFunctions.push(cleanupFn)
  }

  // 执行所有清理函数
  dispose(): void {
    for (const cleanupFn of this.cleanupFunctions) {
      try {
        cleanupFn()
      } catch (error) {
        logger.error('Error during cleanup:', error)
      }
    }
    this.cleanupFunctions = [] // 清空清理函数列表
  }
}
