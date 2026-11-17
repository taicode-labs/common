import type { BootLogger, LayerPolicy, LayersDefinition } from './types.js'

type DefaultInputs = { readonly log: BootLogger }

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
 * - 内核只预置 `log` 输入，其余输入由使用方通过泛型声明：
 *   `defineLayers<ExtraInputs>()({ ... })`。
 *
 * 内核不预置任何具体分层：标准分层由各 adapter（server / web / ...）自己声明。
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
