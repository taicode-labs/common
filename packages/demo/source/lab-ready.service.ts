import { StatefulService, defineService } from '@taicode/common-web/core'

export interface LabReadyState {
  readonly ready: boolean
  /** 装配器调用 init 的时刻；用来对照 loader 拿到的时刻 */
  readonly bootedAt: number
  /** 所有装载完成时才写入 */
  readonly settledAt: number | undefined
  /** 首次 React 提交后执行 ready 的时刻；用来看首屏是否被它阻塞 */
  readonly warmedAt: number | undefined
}

/**
 * 故意慢的 service：init 里等 800ms 才置 ready。
 *
 * 它用来测一件事——「loader 一定在 service init 之后执行」到底成不成立。
 */
export class LabReadyService extends StatefulService<LabReadyState> {
  private state: LabReadyState = { ready: false, bootedAt: 0, settledAt: undefined, warmedAt: undefined }

  protected build(): LabReadyState {
    return this.state
  }

  async boot(): Promise<void> {
    this.state = { ready: false, bootedAt: Date.now(), settledAt: undefined, warmedAt: undefined }
    this.emit()
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 800)
    })
    this.state = { ...this.state, ready: true, settledAt: Date.now() }
    this.emit()
  }

  /** ready 阶段：首次提交后才执行，因此 warmedAt 一定晚于 settledAt */
  warm(): void {
    this.state = { ...this.state, warmedAt: Date.now() }
    this.emit()
  }
}

export const labReady = defineService({
  name: 'labReady',
  create: () => new LabReadyService(),
  init: (service) => service.boot(),
  ready: (service) => { service.warm() },
})