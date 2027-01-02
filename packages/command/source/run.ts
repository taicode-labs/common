import { statSync } from 'node:fs'
import { hostname, userInfo } from 'node:os'
import { resolve } from 'node:path'
import { isatty } from 'node:tty'

import * as prompts from '@clack/prompts'
import { UserError } from '@taicode/common-base'
import { Command, CommanderError } from 'commander'
import { ZodError } from 'zod'

import { createCoreContext, getModuleDefinition, loadEnvironment } from '@taicode/common-core'

import { readSecretFile, writeSecretFile } from './io.js'

import type {
  AppEnv,
  ClientUnit,
  ConfigUnit,
  CoreContextDefinition,
  LoggerLike,
  ServiceUnit,
  StoreUnit,
} from '@taicode/common-core'
import type {
  AnyCommandSpec,
  CommandContext,
  CommandDefinition,
  CommandEnv,
  CommandSecret,
} from './define.js'

const EXIT_SUCCESS = 0
const EXIT_FAILURE = 1
const EXIT_USAGE = 2
const EXIT_PRECONDITION = 3
const EXIT_CANCELLED = 4

class CommandExitError extends Error {
  constructor(readonly exitCode: number, readonly code: string, message: string) {
    super(message)
  }
}

interface CommonOptions {
  readonly json: boolean
  readonly yes: boolean
  readonly nonInteractive: boolean
  readonly verbose: boolean
  readonly dryRun: boolean
  readonly cwd: string
}

interface CommandRuntime {
  readonly stdout: NodeJS.WritableStream
  readonly stderr: NodeJS.WritableStream
  readonly stdin: NodeJS.ReadableStream
  readonly interactive: boolean
}

const defaultRuntime: CommandRuntime = {
  stdout: process.stdout,
  stderr: process.stderr,
  stdin: process.stdin,
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY && isatty(process.stdin.fd)),
}

function kebab(value: string): string {
  return value.replace(/[A-Z]/g, character => `-${character.toLowerCase()}`)
}

function camel(value: string): string {
  return value.replace(/-([a-z])/g, (_match, character: string) => character.toUpperCase())
}

function optionAttribute(flags: string, fallback: string): string {
  const longFlag = flags.match(/--([a-z][a-z0-9-]*)/)?.[1]
  return longFlag === undefined ? camel(fallback) : camel(longFlag)
}

function addCommonOptions(command: Command, definition: AnyCommandSpec): Command {
  command
    .option('--json', '输出稳定的 JSON 结果')
    .option('--yes', '跳过确认，用于受控自动化')
    .option('--non-interactive', '禁止等待交互输入')
    .option('--verbose', '输出诊断日志')
  if (definition.behavior?.dryRun === true) {
    command.option('--dry-run', '仅检查并输出计划，不写入数据')
  }
  return command
}

function addSecretOptions(command: Command, secret: CommandSecret): void {
  command
    .option(`--${kebab(secret.name)}-stdin`, `${secret.description}（从 stdin 读取）`)
    .option(`--${kebab(secret.name)}-file <path>`, `${secret.description}（从文件读取）`)
}

function readCommonOptions(command: Command): CommonOptions {
  const options = command.optsWithGlobals<Record<string, unknown>>()
  const cwd = resolve(typeof options.cwd === 'string' ? options.cwd : process.cwd())
  try {
    if (!statSync(cwd).isDirectory()) {
      throw new CommandExitError(EXIT_USAGE, 'INVALID_CWD', `工作目录不是目录：${cwd}`)
    }
  } catch (error) {
    if (error instanceof CommandExitError) throw error
    throw new CommandExitError(EXIT_USAGE, 'INVALID_CWD', `工作目录不存在：${cwd}`)
  }
  return {
    json: options.json === true,
    yes: options.yes === true,
    nonInteractive: options.nonInteractive === true,
    verbose: options.verbose === true,
    dryRun: options.dryRun === true,
    cwd,
  }
}

function loadCommandEnvironment<Env>(cwd: string): AppEnv<Env> {
  const configEnv = loadEnvironment({ cwd })
  return {
    ...process.env,
    ...configEnv,
  } as AppEnv<Env>
}

async function readStdin(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '')
}

async function resolveSecrets(secrets: readonly CommandSecret[], command: Command, runtime: CommandRuntime, common: CommonOptions): Promise<Record<string, string | undefined>> {
  const values: Record<string, string | undefined> = {}
  const options = command.opts<Record<string, unknown>>()

  for (const secret of secrets) {
    const file = options[`${camel(secret.name)}File`]
    const fromStdin = options[`${camel(secret.name)}Stdin`] === true

    if (typeof file === 'string' && fromStdin) {
      throw new CommandExitError(
        EXIT_USAGE,
        'CONFLICTING_SECRET_SOURCES',
        `${secret.name} 不能同时使用 stdin 和文件`,
      )
    }

    if (typeof file === 'string') {
      const value = readSecretFile(file)
      if (value.length === 0 && secret.required !== false) {
        throw new CommandExitError(EXIT_USAGE, 'SECRET_EMPTY', `${secret.name} 不能为空`)
      }
      values[secret.name] = value
      continue
    }

    if (fromStdin) {
      const value = await readStdin(runtime.stdin)
      if (value.length === 0 && secret.required !== false) {
        throw new CommandExitError(EXIT_USAGE, 'SECRET_EMPTY', `${secret.name} 不能为空`)
      }
      values[secret.name] = value
      continue
    }

    if (common.nonInteractive || !runtime.interactive) {
      if (secret.required === false) {
        values[secret.name] = undefined
        continue
      }
      throw new CommandExitError(
        EXIT_USAGE,
        'SECRET_REQUIRED',
        `${secret.name} 必须通过 --${kebab(secret.name)}-stdin 或 --${kebab(secret.name)}-file 提供`,
      )
    }

    const value = await prompts.password({ message: secret.prompt })
    if (prompts.isCancel(value)) {
      throw new CommandExitError(EXIT_CANCELLED, 'CANCELLED', '用户取消输入')
    }
    const text = String(value)
    if (text.length === 0 && secret.required !== false) {
      throw new CommandExitError(EXIT_USAGE, 'SECRET_EMPTY', `${secret.name} 不能为空`)
    }
    values[secret.name] = text
  }

  return values
}

function createLogger(verbose: boolean, stderr: NodeJS.WritableStream): LoggerLike {
  const write = (level: string, payload: unknown, message?: string): void => {
    if (!verbose && level !== 'warn' && level !== 'error') return
    const fields = typeof payload === 'object' && payload !== null
      ? JSON.stringify(payload)
      : String(payload)
    stderr.write(`[${level}] ${message ?? ''} ${fields}\n`)
  }

  return {
    debug: (payload, message) => { write('debug', payload, message) },
    info: (payload, message) => { write('info', payload, message) },
    warn: (payload, message) => { write('warn', payload, message) },
    error: (payload, message) => { write('error', payload, message) },
  }
}

function commandName(def: AnyCommandSpec): string {
  return def.name
}

function registerCommand<Definition extends AnyCommandSpec>(program: Command, groups: Map<string, Command>, definition: Definition, execute: (definition: Definition, command: Command) => Promise<void>): void {
  const segments = commandName(definition).split(' ')
  if (segments.some(segment => !/^[a-z][a-z0-9-]*$/.test(segment))) {
    throw new Error(`非法命令名：${definition.name}`)
  }

  let parent = program
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index]!
    const path = segments.slice(0, index + 1).join(' ')
    let group = groups.get(path)
    if (group === undefined) {
      group = parent.command(segment).description('')
      groups.set(path, group)
    }
    parent = group
  }

  const leaf = parent.command(segments.at(-1)!)
    .description(definition.summary)

  addCommonOptions(leaf, definition)

  for (const positional of definition.positionals ?? []) {
    leaf.argument(
      `${positional.required === false ? '[' : '<'}${positional.name}${positional.required === false ? ']' : '>'}`,
      positional.description,
    )
  }

  for (const option of definition.options ?? []) {
    if (option.repeatable === true) {
      const collect = (value: string, previous: readonly string[] | undefined): string[] => [
        ...(previous ?? []),
        value,
      ]
      const defaultValue = Array.isArray(option.defaultValue) ? [...option.defaultValue] : []
      if (option.required === true) {
        leaf.requiredOption(option.flags, option.description, collect, defaultValue)
      } else {
        leaf.option(option.flags, option.description, collect, defaultValue)
      }
      continue
    }

    const defaultValue = Array.isArray(option.defaultValue)
      ? [...option.defaultValue]
      : typeof option.defaultValue === 'string' || typeof option.defaultValue === 'boolean'
        ? option.defaultValue
        : undefined
    if (option.required === true) {
      leaf.requiredOption(option.flags, option.description, defaultValue)
    } else {
      leaf.option(option.flags, option.description, defaultValue)
    }
  }

  for (const secret of definition.secrets ?? []) {
    addSecretOptions(leaf, secret)
  }

  leaf.action(async () => {
    await execute(definition, leaf)
  })
}

async function executeCommand<Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(app: CommandDefinition<Stores, Configs, Clients, Services>, definition: AnyCommandSpec, command: Command, runtime: CommandRuntime, envOverride: AppEnv<CommandEnv<Stores, Configs>> | undefined): Promise<void> {
  const common = readCommonOptions(command)
  const rawInput: Record<string, unknown> = {}
  const commandArgs = command.processedArgs
  const positionals = definition.positionals ?? []
  positionals.forEach((positional, index) => {
    rawInput[positional.name] = commandArgs[index]
  })

  const commandOptions = command.opts<Record<string, unknown>>()
  for (const option of definition.options ?? []) {
    rawInput[option.key] = commandOptions[optionAttribute(option.flags, option.key)]
  }

  let input: unknown
  try {
    input = definition.input.parse(rawInput)
  } catch (error) {
    if (error instanceof ZodError) {
      const detail = error.issues
        .map(issue => `${issue.path.join('.') || 'input'}: ${issue.message}`)
        .join('; ')
      throw new CommandExitError(EXIT_USAGE, 'INVALID_INPUT', detail)
    }
    throw error
  }

  const secrets = await resolveSecrets(definition.secrets ?? [], command, runtime, common)
  const behavior = definition.behavior ?? {}

  if ((behavior.destructive === true || behavior.confirm !== undefined) && !common.yes && !common.dryRun) {
    if (common.nonInteractive || !runtime.interactive) {
      throw new CommandExitError(
        EXIT_CANCELLED,
        'CONFIRMATION_REQUIRED',
        '该命令需要确认；自动化环境请显式传入 --yes',
      )
    }

    const confirmed = await prompts.confirm({
      message: behavior.confirm ?? `确认执行 ${definition.name}？`,
    })
    if (prompts.isCancel(confirmed) || confirmed !== true) {
      throw new CommandExitError(EXIT_CANCELLED, 'CANCELLED', '用户取消执行')
    }
  }

  const log = createLogger(common.verbose, runtime.stderr)
  const needsContext = behavior.needsContext !== false
  const env = envOverride ?? loadCommandEnvironment<CommandEnv<Stores, Configs>>(common.cwd)
  const context = needsContext
    ? await createCoreContext(app as CoreContextDefinition<Stores, Configs, Clients, Services>, {
        env,
        log,
        runSeeds: behavior.runSeeds === true,
      })
    : undefined

  try {
    const services = (context?.services ?? {}) as Readonly<Record<string, unknown>>
    const uses = definition.uses as readonly ServiceUnit[]
    const selectedServices = Object.fromEntries(
      uses.map((unit) => {
        const name = getModuleDefinition(unit).name
        return [name, services[name]]
      }),
    )

    const actor = {
      kind: 'local-cli' as const,
      operator: userInfo().username,
      hostname: hostname(),
      command: definition.name,
    }

    const commandContext: CommandContext<CommandEnv<Stores, Configs>, readonly ServiceUnit[]> = {
      env,
      log,
      services: selectedServices as CommandContext<CommandEnv<Stores, Configs>, readonly ServiceUnit[]>['services'],
      actor,
      secrets,
      dryRun: common.dryRun,
      writeSecretFile,
    }

    const run = definition.run as (context: unknown, input: unknown) => unknown
    const result = await run(commandContext, input)
    if (common.json) {
      runtime.stdout.write(`${JSON.stringify({
        ok: true,
        command: definition.name,
        data: result ?? null,
      })}\n`)
      return
    }

    if (typeof result === 'string') {
      runtime.stdout.write(`${result}\n`)
    } else if (result !== undefined && result !== null) {
      runtime.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    }
  } finally {
    await context?.close()
  }
}

function writeError(runtime: CommandRuntime, common: CommonOptions, command: string, error: unknown, exitCode: number): void {
  const code = error instanceof CommandExitError
    ? error.code
    : (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'COMMAND_FAILED')
  const message = error instanceof Error ? error.message : String(error)

  if (common.json) {
    runtime.stdout.write(`${JSON.stringify({ ok: false, command, error: { code, message } })}\n`)
  } else {
    runtime.stderr.write(`错误 [${code}]: ${message}\n`)
  }
  void exitCode
}

export interface RunCommandOptions {
  readonly argv?: readonly string[]
  readonly stdout?: NodeJS.WritableStream
  readonly stderr?: NodeJS.WritableStream
  readonly stdin?: NodeJS.ReadableStream
  readonly interactive?: boolean
}

export interface RunCommandOptionsFor<Env> extends RunCommandOptions {
  readonly env?: AppEnv<Env>
}

export async function runCommand<Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(app: CommandDefinition<Stores, Configs, Clients, Services>, options: RunCommandOptionsFor<CommandEnv<Stores, Configs>> = {}): Promise<number> {
  const runtime: CommandRuntime = {
    stdout: options.stdout ?? defaultRuntime.stdout,
    stderr: options.stderr ?? defaultRuntime.stderr,
    stdin: options.stdin ?? defaultRuntime.stdin,
    interactive: options.interactive ?? defaultRuntime.interactive,
  }
  const argv = options.argv ?? process.argv.slice(2)
  const identity = app.manifest.identity
  const commonOptions = {
    json: argv.includes('--json'),
    yes: argv.includes('--yes'),
    nonInteractive: argv.includes('--non-interactive'),
    verbose: argv.includes('--verbose'),
    dryRun: argv.includes('--dry-run'),
    cwd: process.cwd(),
  }
  const program = new Command()
    .name(identity.service)
    .description(identity.title)
    .version(identity.version, '-v, --version', '显示版本')
    .option('--cwd <directory>', '项目根目录；按 server 相同规则加载环境配置')
    .showHelpAfterError()
    .exitOverride()
    .configureOutput({
      writeOut: value => runtime.stdout.write(value),
      writeErr: value => {
        if (!commonOptions.json) runtime.stderr.write(value)
      },
    })

  let activeCommand = ''
  const groups = new Map<string, Command>()
  for (const definition of app.modules.commands) {
    registerCommand(program, groups, definition, async (current, command) => {
      activeCommand = current.name
      await executeCommand(app, current, command, runtime, options.env)
    })
  }

  try {
    await program.parseAsync([...argv], { from: 'user' })
    return EXIT_SUCCESS
  } catch (error) {
    if (error instanceof CommanderError) {
      if (error.code === 'commander.helpDisplayed' || error.code === 'commander.version') {
        return EXIT_SUCCESS
      }
      const exitCode = error.exitCode === 0 ? EXIT_SUCCESS : EXIT_USAGE
      if (commonOptions.json) {
        writeError(runtime, commonOptions, activeCommand, new CommandExitError(exitCode, 'INVALID_USAGE', error.message), exitCode)
      }
      return exitCode
    }

    const exitCode = error instanceof CommandExitError
      ? error.exitCode
      : (UserError.is(error)
          ? EXIT_PRECONDITION
          : EXIT_FAILURE)
    writeError(runtime, commonOptions, activeCommand, error, exitCode)
    return exitCode
  }
}
