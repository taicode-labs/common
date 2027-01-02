import { getModuleDefinition } from '@taicode/common-core'

import type {
  AppEnv,
  AppIdentity,
  ClientUnit,
  ConfigUnit,
  LoggerLike,
  ModuleKind,
  ModuleUnit,
  ServiceUnit,
  StoreUnit,
  ViewOf,
} from '@taicode/common-core'
import type { z } from 'zod'

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (value: infer Intersection) => void ? Intersection : never
type UnitEnv<Unit> = Unit extends ModuleUnit<ModuleKind, string, unknown, infer Env> ? Env : object
type DefinitionEnv<
  Stores extends readonly StoreUnit[],
  Configs extends readonly ConfigUnit[],
> = [UnitEnv<Stores[number]> | UnitEnv<Configs[number]>] extends [never]
  ? object
  : UnionToIntersection<UnitEnv<Stores[number]> | UnitEnv<Configs[number]>>

export type CommandEnv<
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
> = DefinitionEnv<Stores, Configs>

export type ServiceViewOf<Uses extends readonly ServiceUnit[]> = ViewOf<Uses, 'service'>

export interface CommandActor {
  readonly kind: 'local-cli'
  readonly operator: string
  readonly hostname: string
  readonly command: string
}

export interface CommandContext<
  Env,
  Uses extends readonly ServiceUnit[],
> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
  readonly services: ServiceViewOf<Uses>
  readonly actor: CommandActor
  readonly secrets: Readonly<Record<string, string | undefined>>
  readonly dryRun: boolean
  writeSecretFile(path: string, content: string): void
}

export interface CommandPositional {
  readonly name: string
  readonly description: string
  readonly required?: boolean
}

export interface CommandOption {
  readonly key: string
  readonly flags: string
  readonly description: string
  readonly required?: boolean
  readonly repeatable?: boolean
  readonly defaultValue?: string | boolean | readonly string[]
}

export interface CommandSecret {
  readonly name: string
  readonly description: string
  readonly prompt: string
  readonly required?: boolean
}

export interface CommandBehavior {
  readonly mutates?: boolean
  readonly destructive?: boolean
  readonly confirm?: string
  readonly runSeeds?: boolean
  readonly needsContext?: boolean
  /** 命令自行遵守 context.dryRun；框架仍负责确认与输出语义。 */
  readonly dryRun?: boolean
}

export interface CommandSpec<
  Env,
  Uses extends readonly ServiceUnit[],
  Input extends z.ZodType,
> {
  readonly name: string
  readonly summary: string
  readonly uses: Uses
  readonly input: Input
  readonly positionals?: readonly CommandPositional[]
  readonly options?: readonly CommandOption[]
  readonly secrets?: readonly CommandSecret[]
  readonly behavior?: CommandBehavior
  run(
    context: CommandContext<Env, Uses>,
    input: z.output<Input>,
  ): unknown | Promise<unknown>
}

export interface CommandManifest {
  readonly identity: AppIdentity
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 集合位置必须擦除每条命令各自的 service / input 类型
export type AnyCommandSpec = CommandSpec<any, any, z.ZodType>

export interface CommandModules<
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  readonly stores?: Stores
  readonly configs?: Configs
  readonly clients?: Clients
  readonly services?: Services
  readonly commands: readonly AnyCommandSpec[]
}

export interface CommandDefinition<
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  readonly manifest: CommandManifest
  readonly modules: CommandModules<Stores, Configs, Clients, Services>
}

export function defineOperation<
  const Uses extends readonly ServiceUnit[] = readonly ServiceUnit[],
  Input extends z.ZodType = z.ZodType,
  Env = object,
>(
  definition: CommandSpec<Env, Uses, Input>,
): CommandSpec<Env, Uses, Input> {
  if (definition == null || typeof definition !== 'object') {
    throw new Error('[command] defineOperation 需要定义对象')
  }
  if (typeof definition.name !== 'string' || definition.name === '') {
    throw new Error('[command] defineOperation 缺少 name')
  }
  if (typeof definition.summary !== 'string' || definition.summary === '') {
    throw new Error('[command] defineOperation 缺少 summary')
  }
  if (!Array.isArray(definition.uses)) {
    throw new Error('[command] defineOperation 的 uses 必须是 service 数组')
  }
  return definition
}

export function defineCommand<
  const Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  const Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  const Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  const Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
>(
  definition: CommandDefinition<Stores, Configs, Clients, Services>,
): CommandDefinition<Stores, Configs, Clients, Services> {
  if (definition == null || typeof definition !== 'object') {
    throw new Error('[command] defineCommand 需要定义对象')
  }
  if (definition.manifest == null || typeof definition.manifest !== 'object') {
    throw new Error('[command] defineCommand 需要 manifest')
  }
  const identity = definition.manifest.identity
  if (
    identity === undefined
    || typeof identity.service !== 'string' || identity.service === ''
    || typeof identity.title !== 'string' || identity.title === ''
    || typeof identity.version !== 'string' || identity.version === ''
  ) {
    throw new Error('[command] defineCommand 缺少 manifest.identity：必须声明 { service, title, version }')
  }
  if (definition.modules == null || typeof definition.modules !== 'object') {
    throw new Error('[command] defineCommand 需要 modules')
  }
  if (!Array.isArray(definition.modules.commands)) {
    throw new Error('[command] defineCommand 的 modules.commands 必须是数组')
  }

  const serviceUnits = new Set<ServiceUnit>(definition.modules.services ?? [])
  for (const operation of definition.modules.commands) {
    for (const unit of operation.uses as readonly ServiceUnit[]) {
      const moduleDefinition = getModuleDefinition(unit)
      if (moduleDefinition.kind !== 'service') {
        throw new Error(
          `[command] "${operation.name}" 的 uses 只能引用 service，收到 ${moduleDefinition.kind} "${moduleDefinition.name}"`,
        )
      }
      if (!serviceUnits.has(unit)) {
        throw new Error(
          `[command] "${operation.name}" 引用的 service "${moduleDefinition.name}" 不在 modules.services 里`,
        )
      }
    }
  }

  return definition
}
