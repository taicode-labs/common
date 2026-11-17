import type { LayerPolicy, LayersDefinition } from './types.js'

/**
 * 声明一份 layer 策略。
 *
 * - `dependsOn` 只能引用同一份策略里的 layer；
 * - `inputs` 决定该层 setup 的 ctx 是否出现 `env` / `log`；
 * - 规则本身在定义期校验一次，boot 时还会再校验一次（防止外部模块绕过类型）。
 */
export function defineLayers<const Rules extends LayerPolicy>(rules: Rules): LayersDefinition<Rules> {
  const names = new Set(Object.keys(rules))

  for (const [layer, rule] of Object.entries(rules)) {
    for (const dependency of rule.dependsOn) {
      if (!names.has(dependency)) {
        throw new Error(`[boot] layer "${layer}" 依赖了未知 layer "${dependency}"`)
      }
    }
    for (const input of rule.inputs) {
      if (input !== 'env' && input !== 'log') {
        throw new Error(`[boot] layer "${layer}" 声明了未知输入 "${input}"`)
      }
    }
  }

  return { rules }
}

/** server 标准分层：store → config → client → service（service 可聚合 service） */
export const serverLayers = defineLayers({
  store: {
    dependsOn: [],
    inputs: ['env', 'log'],
  },
  config: {
    dependsOn: ['store'],
    inputs: ['env', 'log'],
  },
  client: {
    dependsOn: ['store', 'config'],
    inputs: ['log'],
  },
  service: {
    dependsOn: ['store', 'config', 'client', 'service'],
    inputs: ['log'],
  },
})

/** web 标准分层：config → client → service（service 可聚合 service） */
export const webLayers = defineLayers({
  config: {
    dependsOn: [],
    inputs: ['env', 'log'],
  },
  client: {
    dependsOn: ['config'],
    inputs: ['log'],
  },
  service: {
    dependsOn: ['config', 'client', 'service'],
    inputs: ['log'],
  },
})
