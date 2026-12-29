import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from 'web-vitals'

/**
 * 性能指标类型
 */
export interface PerformanceMetrics {
  cls?: Metric
  fcp?: Metric
  inp?: Metric
  lcp?: Metric
  ttfb?: Metric
}

/**
 * 性能监控配置
 */
export interface PerformanceMonitorOptions {
  /**
   * 是否启用性能监控
   */
  enabled: boolean
  /**
   * 是否在控制台输出日志
   */
  logToConsole: boolean
  /**
   * 性能指标上报回调
   */
  onMetric?: (metric: Metric) => void
  /**
   * 错误追踪回调
   */
  onError?: (error: Error) => void
}

/**
 * 默认配置
 */
const defaultConfig: PerformanceMonitorOptions = {
  enabled: true,
  logToConsole: true,
}

/**
 * 性能监控器类
 */
export class PerformanceMonitor {
  private config: PerformanceMonitorOptions
  private metrics: PerformanceMetrics = {}
  private isInitialized = false

  constructor(config?: Partial<PerformanceMonitorOptions>) {
    this.config = { ...defaultConfig, ...config }
  }

  /**
   * 初始化性能监控
   */
  init(): void {
    if (this.isInitialized || !this.config.enabled) {
      return
    }

    this.isInitialized = true

    // 注册 Core Web Vitals 监听器
    onCLS(this.handleMetric.bind(this))
    onFCP(this.handleMetric.bind(this))
    onINP(this.handleMetric.bind(this))
    onLCP(this.handleMetric.bind(this))
    onTTFB(this.handleMetric.bind(this))

    // 注册全局错误监听器
    this.setupErrorTracking()

    if (this.config.logToConsole) {
      console.log('[PerformanceMonitor] 性能监控已初始化')
    }
  }

  /**
   * 处理性能指标
   */
  private handleMetric(metric: Metric): void {
    this.metrics[metric.name.toLowerCase() as keyof PerformanceMetrics] = metric

    if (this.config.logToConsole) {
      this.logMetric(metric)
    }

    if (this.config.onMetric) {
      this.config.onMetric(metric)
    }
  }

  /**
   * 输出性能指标到控制台
   */
  private logMetric(metric: Metric): void {
    const { name, value, rating } = metric

    const color = rating === 'good' ? '#22c55e' : rating === 'needs-improvement' ? '#eab308' : '#ef4444'

    console.log(
      `%c[Performance] ${name}: ${value.toFixed(2)} (${rating})`,
      `color: ${color}; font-weight: bold;`
    )
  }

  /**
   * 设置错误追踪
   */
  private setupErrorTracking(): void {
    window.addEventListener('error', (event) => {
      this.handleError(event.error || new Error(event.message))
    })

    window.addEventListener('unhandledrejection', (event) => {
      this.handleError(new Error(`Unhandled Promise Rejection: ${event.reason}`))
    })
  }

  /**
   * 处理错误
   */
  private handleError(error: Error): void {
    if (this.config.logToConsole) {
      console.error('[PerformanceMonitor] 捕获到错误:', error)
    }

    if (this.config.onError) {
      this.config.onError(error)
    }
  }

  /**
   * 获取当前收集的所有性能指标
   */
  getMetrics(): PerformanceMetrics {
    return { ...this.metrics }
  }

  /**
   * 手动记录自定义性能指标
   */
  recordCustomMetric(name: string, value: number, metadata?: Record<string, unknown>): void {
    const customMetric = {
      name,
      value,
      rating: value < 100 ? 'good' : value < 300 ? 'needs-improvement' : 'poor',
      delta: value,
      entries: [],
      id: `custom-${Date.now()}`,
      navigationType: 'navigate' as const,
    } as unknown as Metric

    this.handleMetric(customMetric)

    if (this.config.logToConsole && metadata) {
      console.log('[PerformanceMonitor] 自定义指标元数据:', metadata)
    }
  }

  /**
   * 手动报告错误
   */
  reportError(error: Error | string): void {
    const errorObj = typeof error === 'string' ? new Error(error) : error
    this.handleError(errorObj)
  }
}

// 创建单例实例
let monitorInstance: PerformanceMonitor | null = null

/**
 * 获取性能监控器单例
 */
export function getPerformanceMonitor(config?: Partial<PerformanceMonitorOptions>): PerformanceMonitor {
  if (!monitorInstance) {
    monitorInstance = new PerformanceMonitor(config)
  }
  return monitorInstance
}

/**
 * 初始化性能监控（便捷函数）
 */
export function initPerformanceMonitoring(config?: Partial<PerformanceMonitorOptions>): void {
  const monitor = getPerformanceMonitor(config)
  monitor.init()
}
