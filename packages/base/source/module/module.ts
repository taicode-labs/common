/**
 * 模块图内核：分层策略 + 声明序 + 依赖校验。
 *
 * 它只回答静态问题——「哪些层、层能引用哪些层、模块之间是否合法、按什么顺序构造与释放」——
 * 不持有任何运行时（没有 logger、没有异步、没有构造 / 初始化回调），因此 server / web /
 * worker 都能用同一份口径，也都能在单测里直接断言。
 *
 * 构造与释放的**执行**留给使用方：各运行时的阶段划分不同（server 要在 store 与 config
 * 之间装 HTTP 契约、config 要按固定节拍独自刷新），内核只给出稳定的顺序。
 */

/** 一层允许引用哪些层（含自身表示允许同层引用） */
export interface LayerRule {
  readonly dependsOn: readonly string[]
}

export type LayerPolicy<Layer extends string = string> = Readonly<Record<Layer, LayerRule>>

/** 模块图的节点：层 + 层内唯一的 name + 它引用的节点 */
export interface ModuleNode<Layer extends string = string> {
  readonly layer: Layer
  readonly name: string
  readonly uses: readonly ModuleNode<Layer>[]
}

export interface ModulePlan<Layer extends string, Node extends ModuleNode<Layer>> {
  /** 层顺序：与策略的声明序一致 */
  readonly order: readonly Layer[]
  /** 每层内按声明序排列的节点 */
  readonly layers: Readonly<Record<Layer, readonly Node[]>>
}

/**
 * 声明一份分层策略，并校验 `dependsOn` 只引用同一份策略里的层。
 *
 * 层名与层数完全由使用方决定；内核不预置任何具体分层。
 */
export function defineLayerPolicy<const Policy extends LayerPolicy>(policy: Policy): Policy {
  const names = new Set(Object.keys(policy))

  for (const [layer, rule] of Object.entries(policy)) {
    for (const dependency of rule.dependsOn) {
      if (!names.has(dependency)) {
        throw new Error(`[module] layer "${layer}" 依赖了未知 layer "${dependency}"`)
      }
    }
  }

  return policy
}

/**
 * 校验模块图并给出构造 / 释放顺序。
 *
 * 不变式（每条都在这里兜底，不依赖调用方先校验）：
 * 1. 每个节点的 `layer` 都在策略里；
 * 2. 同层内 `name` 唯一（跨层可以同名：视图按层聚合）；
 * 3. `uses` 的目标必须在本次装配里，且目标层在本层 `dependsOn` 里；
 * 4. 同层只能引用**声明更早**的节点；
 * 5. 依赖无环（跨层环由策略决定，仍在这里检查）。
 */
export function planModules<Layer extends string, Node extends ModuleNode<Layer>>(policy: LayerPolicy<Layer>, modules: readonly Node[]): ModulePlan<Layer, Node> {
  const order = Object.keys(policy) as Layer[]
  const policyByLayer = policy as Readonly<Record<string, LayerRule>>

  const layers = {} as Record<Layer, Node[]>
  for (const layer of order) {
    layers[layer] = []
  }

  const declared = new Set<string>()
  for (const module of modules) {
    if (!(module.layer in policyByLayer)) {
      throw new Error(`[module] "${module.name}" 使用了未知的层 "${module.layer}"`)
    }
    const key = `${module.layer}:${module.name}`
    if (declared.has(key)) {
      throw new Error(`[module] ${module.layer} 层里有重复的 name "${module.name}"：视图按 name 聚合，重名等于静默覆盖`)
    }
    declared.add(key)
    layers[module.layer].push(module)
  }

  const byKey = new Map<string, Node>()
  const position = new Map<Node, number>()
  for (const layer of order) {
    layers[layer].forEach((node, index) => {
      byKey.set(`${layer}:${node.name}`, node)
      position.set(node, index)
    })
  }

  for (const layer of order) {
    const allowed = policyByLayer[layer]!.dependsOn

    for (const node of layers[layer]) {
      for (const target of node.uses) {
        if (!(target.layer in policyByLayer)) {
          throw new Error(`[module] ${layer} "${node.name}" 引用的 "${target.name}" 使用了未知的层 "${target.layer}"`)
        }

        const declaredTarget = byKey.get(`${target.layer}:${target.name}`)
        if (declaredTarget === undefined) {
          throw new Error(`[module] ${layer} "${node.name}" 引用的 ${target.layer} "${target.name}" 不在本次装配里`)
        }
        if (!allowed.includes(target.layer)) {
          throw new Error(`[module] ${layer} "${node.name}" 不能引用 ${target.layer} "${target.name}"：${layer} 层允许的层是 [${allowed.join(', ') || '—'}]`)
        }
        if (target.layer === layer && position.get(declaredTarget)! >= position.get(node)!) {
          throw new Error(`[module] ${layer} "${node.name}" 引用了同层的 "${target.name}"，但后者声明在它之后：同层只能引用更早声明的模块`)
        }
      }
    }
  }

  assertAcyclic(layers, order)

  return { order, layers }
}

/** 未解析的 `uses` 目标不会进图（上面已拦），这里只沿已声明的节点走 */
function assertAcyclic<Layer extends string, Node extends ModuleNode<Layer>>(layers: Readonly<Record<Layer, readonly Node[]>>, order: readonly Layer[]): void {
  const state = new Map<Node, 'visiting' | 'done'>()
  const stack: Node[] = []

  const visit = (node: Node): void => {
    const current = state.get(node)
    if (current === 'done') {
      return
    }
    if (current === 'visiting') {
      const start = stack.indexOf(node)
      const path = [...stack.slice(start), node].map((entry) => entry.name)
      throw new Error(`[module] 依赖存在环：${path.join(' -> ')}`)
    }

    state.set(node, 'visiting')
    stack.push(node)
    for (const target of node.uses) {
      visit(target as Node)
    }
    stack.pop()
    state.set(node, 'done')
  }

  for (const layer of order) {
    for (const node of layers[layer]) {
      visit(node)
    }
  }
}

/** 生命周期方向：`setup` 正向、`teardown` 反向 */
export type LifecycleDirection = 'setup' | 'teardown'

/**
 * 一个生命周期阶段：内核只决定**方向与顺序**，做什么由使用方提供。
 *
 * `setup` 按层序 + 层内声明序，`teardown` 按层逆序 + 层内逆序；`layers` 把阶段收窄到
 * 指定层（teardown 时这个列表本身也逆序）。业务可以注册任意多个阶段（预热、停写、
 * 关闭外部连接……），不需要改动内核。
 */
export interface LifecyclePhase<Node> {
  /** 阶段名：只用于报错定位 */
  readonly name: string
  readonly direction: LifecycleDirection
  /** 只作用于这些层；省略表示全部层 */
  readonly layers?: readonly string[]
  run(node: Node): void | Promise<void>
}

/**
 * 按声明序**串行**驱动阶段；单个 `run` 失败即停（要不要吞错由 `run` 自己决定）。
 *
 * 内核不缓存任何运行期状态：阶段拿到的是节点本身，取值 / 记录由使用方完成。
 */
export async function runModules<Layer extends string, Node extends ModuleNode<Layer>>(plan: ModulePlan<Layer, Node>, phases: readonly LifecyclePhase<Node>[]): Promise<void> {
  for (const phase of phases) {
    const layers = phase.layers ?? plan.order
    const orderedLayers = phase.direction === 'setup' ? layers : [...layers].reverse()

    for (const layer of orderedLayers) {
      if (!(plan.order as readonly string[]).includes(layer)) {
        throw new Error(`[module] 阶段 "${phase.name}" 引用了未知 layer "${layer}"`)
      }

      const declared = plan.layers[layer as Layer]
      const nodes = phase.direction === 'setup' ? declared : [...declared].reverse()
      for (const node of nodes) {
        await phase.run(node)
      }
    }
  }
}
