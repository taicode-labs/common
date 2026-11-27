/**
 * 开发环境的热更新闪烁提示。
 *
 * Vite 一次热替换的顺序是 `vite:beforeUpdate` → 应用新模块 → `vite:afterUpdate`；
 * 因为 React 的提交是异步调度的，真正的 DOM 改动可能落在 `afterUpdate` 之后。这里在
 * 整个窗口内用 MutationObserver 收集被改动的节点，等改动安静下来后在它们的公共祖先上
 * 盖一张黄色遮罩，闪一下即淡出。
 *
 * 只是开发期的可视化辅助：不参与装配，也不描述任何状态；入口只在 `import.meta.hot`
 * 存在时调用它，生产构建不会执行。
 */

/** 只取用到的 HMR 事件，避免把 Vite 类型带进代码 */
interface HmrHotContext {
  on(event: 'vite:beforeUpdate' | 'vite:afterUpdate' | 'vite:beforeFullReload', callback: () => void): void
  off(event: 'vite:beforeUpdate' | 'vite:afterUpdate' | 'vite:beforeFullReload', callback: () => void): void
}

/** 从 `afterUpdate` 起等这么久没有新改动就认为提交完成 */
const QUIET_MS = 80
/** 提交迟迟不来时的等待上限：超时也按现有改动闪一次 */
const MAX_WAIT_MS = 800
/** 遮罩淡出时长 */
const FADE_MS = 260

/**
 * 在 `container` 上观察热更新期间被改动的 DOM，并在改动区域的公共祖先上闪一层黄色遮罩。
 *
 * 返回拆除函数：移除监听、断开观察、清掉尚未结束的遮罩。
 */
export function installHmrFlash(hot: HmrHotContext, container: Element): () => void {
  let observer: MutationObserver | undefined
  let touched = new Set<Element>()
  let settleTimer: number | undefined
  let overlayTimer: number | undefined
  let overlay: Element | undefined
  /** 是否已经过了 `afterUpdate`、正在等改动安静 */
  let waiting = false
  let deadline = 0

  const clearOverlay = (): void => {
    if (overlayTimer !== undefined) window.clearTimeout(overlayTimer)
    overlayTimer = undefined
    overlay?.remove()
    overlay = undefined
  }

  const stop = (): void => {
    observer?.disconnect()
    observer = undefined
    waiting = false
    if (settleTimer !== undefined) window.clearTimeout(settleTimer)
    settleTimer = undefined
  }

  const schedule = (): void => {
    if (settleTimer !== undefined) window.clearTimeout(settleTimer)
    const left = deadline - performance.now()
    settleTimer = window.setTimeout(settle, Math.max(0, Math.min(QUIET_MS, left)))
  }

  const collect = (records: readonly MutationRecord[]): void => {
    for (const record of records) {
      // 文本 / 属性改动的 target 是文本节点或元素；childList 的 target 是发生增删的父元素，
      // 正好代表这块区域
      const target = record.target instanceof Element ? record.target : record.target.parentElement
      if (target !== null && container.contains(target)) touched.add(target)

      // 新增的元素可能是真正的改动点（例如换了一棵子树）；删除的节点已脱离文档，
      // 位置信息不可用，交给 childList 的 target 表达
      for (const node of record.addedNodes) {
        if (node instanceof Element && container.contains(node)) touched.add(node)
      }
    }

    if (waiting) schedule()
  }

  const settle = (): void => {
    settleTimer = undefined
    waiting = false
    // 先取走队列里还没交给回调的记录，再断开；断开后队列会被清空
    collect(observer?.takeRecords() ?? [])
    stop()

    const elements = [...touched].filter((element) => element.isConnected)
    touched = new Set()
    const region = regionOf(elements, container)
    if (region !== undefined) flash(region)
  }

  const flash = (rect: DOMRect): void => {
    if (rect.width < 1 && rect.height < 1) return
    clearOverlay()

    const element = document.createElement('div')
    element.setAttribute('data-hmr-flash', '')
    element.setAttribute('aria-hidden', 'true')

    // 整屏级别的改动（例如 routes 文件变化）只勾边，避免大面积黄色盖住内容
    const large = rect.width * rect.height > window.innerWidth * window.innerHeight * 0.5
    const style = element.style
    style.position = 'fixed'
    style.left = `${rect.left - 2}px`
    style.top = `${rect.top - 2}px`
    style.width = `${rect.width + 4}px`
    style.height = `${rect.height + 4}px`
    style.border = '1px solid rgba(250, 204, 21, 0.9)'
    style.borderRadius = '6px'
    style.background = `rgba(250, 204, 21, ${large ? 0.1 : 0.22})`
    style.boxShadow = '0 0 0 3px rgba(250, 204, 21, 0.1), 0 0 24px rgba(250, 204, 21, 0.25)'
    style.pointerEvents = 'none'
    style.zIndex = '2147483647'
    style.opacity = '1'
    style.transition = `opacity ${FADE_MS}ms ease-out`

    overlay = element
    document.body.append(element)

    // 等浏览器把初始样式画出来再改透明度，否则遮罩会直接以透明状态插入
    requestAnimationFrame(() => {
      requestAnimationFrame(() => { element.style.opacity = '0' })
    })
    overlayTimer = window.setTimeout(() => {
      element.remove()
      if (overlay === element) overlay = undefined
      overlayTimer = undefined
    }, FADE_MS + 160)
  }

  const begin = (): void => {
    stop()
    clearOverlay()
    touched = new Set()
    if (observer === undefined) observer = new MutationObserver(collect)
    observer.observe(container, { subtree: true, childList: true, characterData: true, attributes: true })
  }

  const afterUpdate = (): void => {
    if (observer === undefined) return
    waiting = true
    deadline = performance.now() + MAX_WAIT_MS
    schedule()
  }

  const cancel = (): void => {
    stop()
    touched = new Set()
    clearOverlay()
  }

  hot.on('vite:beforeUpdate', begin)
  hot.on('vite:afterUpdate', afterUpdate)
  hot.on('vite:beforeFullReload', cancel)

  return () => {
    hot.off('vite:beforeUpdate', begin)
    hot.off('vite:afterUpdate', afterUpdate)
    hot.off('vite:beforeFullReload', cancel)
    cancel()
  }
}

/** 改动区域的公共祖先；范围退化成整个容器时，改用改动元素的并集矩形 */
function regionOf(elements: readonly Element[], container: Element): DOMRect | undefined {
  if (elements.length === 0) return undefined

  let ancestor: Element | null = elements[0]
  for (const element of elements.slice(1)) {
    while (ancestor !== null && !ancestor.contains(element)) ancestor = ancestor.parentElement
    if (ancestor === null) return undefined
  }

  if (ancestor !== null && ancestor !== container) return ancestor.getBoundingClientRect()
  return unionRect(elements)
}

function unionRect(elements: readonly Element[]): DOMRect | undefined {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY

  for (const element of elements) {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) continue
    left = Math.min(left, rect.left)
    top = Math.min(top, rect.top)
    right = Math.max(right, rect.right)
    bottom = Math.max(bottom, rect.bottom)
  }

  if (left === Number.POSITIVE_INFINITY || top === Number.POSITIVE_INFINITY) return undefined
  return new DOMRect(left, top, right - left, bottom - top)
}