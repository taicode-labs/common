import type { BootEnv, BootLogger, LayerPolicy, LayersDefinition } from './types.js'

type DefaultInputs = { readonly env: BootEnv; readonly log: BootLogger }

function assertLayers(rules: LayerPolicy): void {
  const names = new Set(Object.keys(rules))

  for (const [layer, rule] of Object.entries(rules)) {
    for (const dependency of rule.dependsOn) {
      if (!names.has(dependency)) {
        throw new Error(`[boot] layer "${layer}" 依赖了未知 layer "${dependency}"`)
      }
    }
  }
}

/**
 * 声明一份 layer 策略。
 *
 * - `dependsOn` 只能引用同一份策略里的 layer；
 * - `inputs` 决定该层 setup 的 ctx 出现哪些输入；
 * - 不带泛型时默认输入为 `{ env, log }`；带泛型时用于 adapter 自定义输入：
 *   `defineLayers<ServerInputs>()({ ... })`。
 */
export function defineLayers<const Rules extends LayerPolicy>(rules: Rules): LayersDefinition<Rules, DefaultInputs>
export function defineLayers<Inputs extends Record<string, unknown>>(): <const Rules extends LayerPolicy>(rules: Rules) => LayersDefinition<Rules, DefaultInputs & Inputs>
export function defineLayers(rules?: LayerPolicy): LayersDefinition<LayerPolicy, Record<string, unknown>> | ((rules: LayerPolicy) => LayersDefinition<LayerPolicy, Record<string, unknown>>) {
  if (rules === undefined) {
    return (next: LayerPolicy) => {
      assertLayers(next)
      return { rules: next }
    }
  }

  assertLayers(rules)
  return { rules }
}

/** server 标准分层（base 默认输入版）：store → config → client → service */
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

/** web 标准分层：config → client → service */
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
