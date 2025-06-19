export type PollerTask = () => Promise<void> | void

export class Poller {
  private task: PollerTask       // 需要执行的函数
  private interval: number // 执行间隔（毫秒）
  private isRunning: boolean = false; // 运行状态
  private timeoutId?: number // 定时器 ID
  private resolveCurrentWait?: () => void // 用于中断等待的 resolve 函数

  constructor(task: PollerTask, interval: number) {
    this.task = task
    this.interval = interval
  }

  // 异步执行循环
  private async run(): Promise<void> {
    while (this.isRunning) {
      try {
        await this.task() // 执行任务（同步/异步）
      } catch (error) {
        console.error("Task execution error:", error) // 错误处理
      }

      // 等待指定间隔（可被 stop 中断）
      await new Promise<void>((resolve) => {
        this.resolveCurrentWait = resolve
        this.timeoutId = setTimeout(() => {
          this.resolveCurrentWait = undefined
          resolve()
        }, this.interval)
      })
    }
  }

  // 启动轮训
  start(): void {
    if (this.isRunning) return
    this.isRunning = true
    this.run()
  }

  // 停止轮训
  stop(): void {
    if (!this.isRunning) return
    this.isRunning = false

    // 清除定时器和立即结束等待
    if (this.timeoutId) {
      clearTimeout(this.timeoutId)
      this.timeoutId = undefined
    }
    if (this.resolveCurrentWait) {
      this.resolveCurrentWait()
      this.resolveCurrentWait = undefined
    }
  }
}
