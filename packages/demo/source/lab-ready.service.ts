import { ServiceStore, defineService } from '@taicode/common-web/core'

export interface LabReadyState {
  readonly ready: boolean
  /** 装配器调用 init 的时刻；用来对照 loader 拿到的时刻 */
  readonly bootedAt: number
  /** 所有装载完成时才写入 */
  readonly settledAt: number | undefined
}

/**
 * 故意慢的 service：init 里等 800ms 才置 ready。
 *
 * 它用来测一件事——「loader 一定在 service init 之后执行」到底成不成立。
 */
export class LabReadyService extends ServiceStore<LabReadyState> {
  private state: LabReadyState = { ready: false, bootedAt: 0, settledAt: undefined }

  protected build(): LabReadyState {
    return this.state
  }

  async boot(): Promise<void> {
    this.state = { ready: false, bootedAt: Date.now(), settledAt: undefined }
    this.emit()
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 800)
    })
    this.state = { ...this.state, ready: true, settledAt: Date.now() }
    this.emit()
  }
}

export const labReady = defineService({
  name: 'labReady',
  create: () => new LabReadyService(),
  init: (service) => service.boot(),
})