/**
 * 模块图内核：分层策略 + 声明序 + 依赖解析 + 生命周期顺序。
 *
 * 它只回答静态问题——「哪些层、层能引用哪些层、模块之间是否合法、按什么顺序构造与释放」——
 * 不持有任何运行时（没有 logger、没有异步、没有构造 / 初始化回调），因此 server / web /
 * worker 都能用同一份口径，也都能在单测里直接断言。
 *
 * 构造与释放的**执行**留给使用方：各运行时的阶段划分不同（server 要在 store 与 config
 * 之间装 HTTP 契约、config 要按固定节拍独自刷新），内核只给出稳定的顺序。
 */

/**
 * 一层的规则：能引用哪些层（含自身表示允许同层引用），以及本层能拿到哪些**环境输入**。
 *
 * 依赖视图（`stores` / `configs` …）不在这里：它们由模块自己的 `uses` 声明，内核只负责
 * 把「环境输入」按层收口——`log` 之外还有什么，由使用方决定。
 */
export interface LayerRule {
  readonly uses: readonly string[]
  readonly inputs: readonly string[]
}

export type LayerPolicy<Layer extends string = string> = Readonly<Record<Layer, LayerRule>>

/** 依赖引用：内核只要求能读出 `name`，其余语义（能力 / 覆盖 / 身份）由 `planModules` 的 resolver 决定 */
export interface ModuleReference {
  readonly name: string
}

/** 模块图的节点：层 + 层内唯一的 name + 它引用的节点 */
export interface ModuleNode<Layer extends string = string, Reference extends ModuleReference = ModuleReference> {
  readonly layer: Layer
  readonly name: string
  readonly uses: readonly Reference[]
}

export interface ModulePlan<Layer extends string, Node extends ModuleNode<Layer>> {
  /** 层顺序：与策略的声明序一致 */
  readonly order: readonly Layer[]
  /** 每层内按声明序排列的节点 */
  readonly layers: Readonly<Record<Layer, readonly Node[]>>
  /**
   * 依赖边：节点 → 它直接引用的节点。
   *
   * 装配器可以据此做依赖驱动的并发调度：`create` 只等依赖的 `create`，`init` 只等依赖的
   * `init`。按 `order` / `layers` 严格串行仍然安全，但不是唯一解。
   */
  readonly dependencies: ReadonlyMap<Node, readonly Node[]>
}

/**
 * 声明一份分层策略：**声明序就是依赖序**。
 *
 * - `uses` 只能引用同一份策略里的层；
 * - 除自身（同层引用）外，被引用的层必须声明在本层之前——否则构造序与依赖序相反，
 *   层间成环在定义期就不可能存在；
 * - `inputs` 原样保留，交给使用方在构造 ctx 时消费。
 *
 * 层名与层数完全由使用方决定；内核不预置任何具体分层。
 */
export function defineLayerPolicy<const Policy extends LayerPolicy>(policy: Policy): Policy {
  const order = Object.keys(policy)
  const position = new Map(order.map((layer, index) => [layer, index]))

  for (const [layer, rule] of Object.entries(policy)) {
    for (const dependency of rule.uses) {
      const dependencyPosition = position.get(dependency)
      if (dependencyPosition === undefined) {
        throw new Error(`[module] layer "${layer}" 引用了未知 layer "${dependency}"`)
      }
      if (dependency !== layer && dependencyPosition > position.get(layer)!) {
        throw new Error(`[module] layer "${layer}" 引用了 "${dependency}"，但后者声明在它之后：层顺序即依赖顺序`)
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
 * 3. `uses` 的目标必须能解析到本次装配里的节点；
 * 4. 目标层在本层 `uses` 里；
 * 5. 同层只能引用**声明更早**的节点；
 * 6. 依赖无环（策略经 `defineLayerPolicy` 校验后已不可能，这里仍兜底裸策略）。
 *
 * `resolve` 是**依赖策略**：引用是什么形状、能力如何落到接管单元上，都由使用方决定；
 * 内核只消费解析结果，并在拿不到节点时按「不在本次装配里」报错。
 */
export function planModules<Layer extends string, Reference extends ModuleReference, Node extends ModuleNode<Layer, Reference>>(policy: LayerPolicy<Layer>, modules: readonly Node[], resolve: (reference: Reference, owner: Node) => Node | undefined): ModulePlan<Layer, Node> {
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

  const position = new Map<Node, number>()
  for (const layer of order) {
    layers[layer].forEach((node, index) => {
      position.set(node, index)
    })
  }

  const edges = new Map<Node, readonly Node[]>()

  for (const layer of order) {
    const allowed = policyByLayer[layer]!.uses

    for (const node of layers[layer]) {
      const targets: Node[] = []

      for (const reference of node.uses) {
        const target = resolve(reference, node)
        // resolver 也可能返回本次装配外的节点（例如按名字查到了别处的图）：同样按「不在图里」处理
        if (target === undefined || !position.has(target)) {
          throw new Error(`[module] ${layer} "${node.name}" 引用的 "${reference.name}" 不在本次装配里`)
        }
        if (!allowed.includes(target.layer)) {
          throw new Error(`[module] ${layer} "${node.name}" 不能引用 ${target.layer} "${target.name}"：${layer} 层允许的层是 [${allowed.join(', ') || '—'}]`)
        }
        if (target.layer === layer && position.get(target)! >= position.get(node)!) {
          throw new Error(`[module] ${layer} "${node.name}" 引用了同层的 "${target.name}"，但后者声明在它之后：同层只能引用更早声明的模块`)
        }

        targets.push(target)
      }

      edges.set(node, targets)
    }
  }

  assertAcyclic(layers, order, edges)

  return { order, layers, dependencies: edges }
}

/** 未解析的 `uses` 目标不会进图（上面已拦），这里只沿已解析的边走 */
function assertAcyclic<Layer extends string, Node extends ModuleNode<Layer>>(layers: Readonly<Record<Layer, readonly Node[]>>, order: readonly Layer[], edges: ReadonlyMap<Node, readonly Node[]>): void {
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
    for (const target of edges.get(node) ?? []) {
      visit(target)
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
