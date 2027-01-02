import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const errors = []
const packages = ['base', 'core', 'server', 'command', 'web']
const sourceExtensions = ['.ts', '.tsx']
const checkerCache = new Map()

function fail(message) {
  errors.push(message)
}

function readPackage(packageName) {
  const packageRoot = path.join(repoRoot, 'packages', packageName)
  return {
    packageRoot,
    manifest: JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8')),
  }
}

function sourceFileForTarget(packageRoot, target) {
  if (typeof target === 'string') {
    return fs.existsSync(path.join(packageRoot, target))
      ? path.join(packageRoot, target)
      : undefined
  }

  if (!target.default?.startsWith('./output/')) return undefined
  const stem = target.default.slice('./output/'.length).replace(/\.js$/, '')
  const candidates = [
    ...sourceExtensions.map(extension => path.join(packageRoot, 'source', `${stem}${extension}`)),
    ...sourceExtensions.map(extension => path.join(packageRoot, 'source', stem, `index${extension}`)),
  ]
  return candidates.find(candidate => fs.existsSync(candidate))
}

for (const packageName of packages) {
  const { packageRoot, manifest } = readPackage(packageName)
  for (const [exportKey, target] of Object.entries(manifest.exports)) {
    if (exportKey.includes('*')) {
      fail(`@taicode/common-${packageName} uses wildcard export "${exportKey}"`)
    }
    if (sourceFileForTarget(packageRoot, target) === undefined) {
      fail(`@taicode/common-${packageName} export "${exportKey}" does not map to a source file`)
    }
    if (exportKey.includes('test') && !exportKey.endsWith('/testing')) {
      fail(`@taicode/common-${packageName} mixes test-only API into production export "${exportKey}"`)
    }
  }
}

const forbiddenExportKeys = {
  base: ['./internal/module'],
  server: ['./core', './schema', './redis', './redis-queue', './redis-queue/test', './redis-queue/testing'],
  web: ['./hooks/use-mobile', './utils/cache-api'],
}

for (const packageName of packages) {
  const { manifest } = readPackage(packageName)
  for (const exportKey of forbiddenExportKeys[packageName] ?? []) {
    if (exportKey in manifest.exports) {
      fail(`@taicode/common-${packageName} keeps removed export "${exportKey}"`)
    }
  }
}

const webManifest = readPackage('web').manifest
const barrelGroups = ['components', 'hooks', 'services', 'utils', 'layout']
for (const group of barrelGroups) {
  const barrelPath = path.join(repoRoot, 'packages', 'web', 'source', group, 'index.ts')
  const barrel = fs.readFileSync(barrelPath, 'utf8')
  const reexportPattern = /export\s+\*\s+from\s+['"]\.\/([^'"]+)['"]/g
  for (const match of barrel.matchAll(reexportPattern)) {
    const relative = match[1].replace(/\.js$/, '')
    const moduleName = relative.endsWith('/index')
      ? relative.slice(0, -'/index'.length)
      : relative
    const exportKey = `./${group}/${moduleName}`
    if (!(exportKey in webManifest.exports)) {
      fail(`@taicode/common-web/${group} exports ${moduleName}, but package.json has no "${exportKey}" entry`)
    }
  }
}

function createChecker(packageName) {
  const cached = checkerCache.get(packageName)
  if (cached) return cached

  const packageRoot = path.join(repoRoot, 'packages', packageName)
  const configPath = path.join(packageRoot, 'tsconfig.json')
  const config = ts.readConfigFile(configPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, packageRoot)
  const program = ts.createProgram(parsed.fileNames, parsed.options)
  const context = { program, checker: program.getTypeChecker() }
  checkerCache.set(packageName, context)
  return context
}

function collectModuleSpecifiers(packageName) {
  const { program } = createChecker(packageName)
  const specifiers = new Set()

  const visit = node => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      && node.moduleSpecifier
      && ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.add(node.moduleSpecifier.text)
    } else if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length === 1
      && ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.add(node.arguments[0].text)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      const literal = node.argument.literal
      if (ts.isStringLiteral(literal)) specifiers.add(literal.text)
    }
    ts.forEachChild(node, visit)
  }

  for (const sourceFile of program.getSourceFiles()) {
    if (!sourceFile.fileName.startsWith(path.join(repoRoot, 'packages', packageName, 'source'))) continue
    visit(sourceFile)
  }

  return specifiers
}

function isForbiddenModule(specifier, forbidden) {
  return forbidden.some(prefix => specifier === prefix || specifier.startsWith(`${prefix}/`))
}

const forbiddenModules = {
  core: ['@taicode/common-server', 'commander', 'fastify'],
  command: ['@taicode/common-server', 'fastify'],
}

for (const [packageName, forbidden] of Object.entries(forbiddenModules)) {
  const { manifest } = readPackage(packageName)
  const declared = [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]
  for (const dependency of declared) {
    if (isForbiddenModule(dependency, forbidden)) {
      fail(`@taicode/common-${packageName} declares forbidden dependency "${dependency}"`)
    }
  }
  for (const specifier of collectModuleSpecifiers(packageName)) {
    if (isForbiddenModule(specifier, forbidden)) {
      fail(`@taicode/common-${packageName} imports forbidden module "${specifier}"`)
    }
  }
}

function exportsOf({ program, checker }, filePath) {
  const sourceFile = program.getSourceFile(filePath)
  if (!sourceFile) {
    fail(`TypeScript could not load ${filePath}`)
    return []
  }
  const symbol = checker.getSymbolAtLocation(sourceFile)
  return symbol ? checker.getExportsOfModule(symbol) : []
}

function assertNoExports(packageName, filePath, forbidden) {
  const context = createChecker(packageName)
  const names = new Set(exportsOf(context, filePath).map(symbol => symbol.getName()))
  for (const name of forbidden) {
    if (names.has(name)) fail(`${filePath} exposes internal API "${name}"`)
  }
  return context
}

function collectPublicExports(packageName) {
  const context = createChecker(packageName)
  const { packageRoot, manifest } = readPackage(packageName)
  const names = new Set()

  for (const target of Object.values(manifest.exports)) {
    const filePath = sourceFileForTarget(packageRoot, target)
    if (!filePath || !sourceExtensions.some(extension => filePath.endsWith(extension))) continue
    for (const symbol of exportsOf(context, filePath)) {
      names.add(symbol.getName())
    }
  }

  return { context, names }
}

const legacyPublicNames = {
  base: [
    'SeedValue',
    'Service',
    'objectMerge',
    'OffFn',
    'Listener',
    'debounceFn',
    'throttleFn',
    'getRandomColor',
    'getRandomColors',
    'interpolateColors',
    'FormatterConfig',
    'ErrorFormatterOptions',
    'MemoryTransport',
    'MemoryTransportOptions',
    'FlowQueueOnGenerate',
    'customDelayFn',
    'randomString',
    'startOfDay',
    'endOfDay',
    'lastNaturalDays',
    'setupIssuePathKey',
    'mergeObjects',
    'LogFormatterConfig',
    'EventListener',
    'FlowQueueRetryConfig',
    'FlowQueueDelayConfig',
  ],
  core: [
    'AnyCore',
    'ClientsOf',
    'ConfigsOf',
    'Core',
    'CoreDefinition',
    'CoreModules',
    'EnvOf',
    'NormalizedCoreDefinition',
    'ServicesOf',
    'StoresOf',
    'defineCore',
  ],
  command: [
    'CommandApp',
    'defineCommandApp',
    'defineCommandsFor',
    'runCommandApp',
    'RunCommandAppOptions',
    'RunCommandAppOptionsFor',
  ],
  server: [
    'auth',
    'AuthVerificationContext',
    'AuthServiceCredential',
    'Created',
    'created',
    'raw',
    'fuzzQueryParamsSchema',
    'fuzzQueryResultSchema',
    'TaskData',
    'BatchConsumerConfig',
    'ConfigFromDefinition',
    'ServerClients',
    'ServerConfigs',
    'ServerEnv',
    'ServerRoleDefinition',
    'ServerServices',
    'ServerStores',
    'ServerViewOf',
    'pagingSchema',
    'sortSchema',
    'queryParamsSchema',
    'queryResultSchema',
    'cursorPagingSchema',
    'cursorQueryParamsSchema',
    'cursorQueryResultSchema',
    'listParamsSchema',
    'listResultSchema',
    'rangeQueryParamsSchema',
    'rangeQueryResultSchema',
    'statisticQueryParamsSchema',
    'statisticQueryResultSchema',
    'fuzzyQueryParamsSchema',
    'fuzzyQueryResultSchema',
    'responseSchema',
    'routerSchema',
    'createCreatedResponse',
    'CreatedResponse',
    'createRawResponse',
    'createSuccessResponse',
    'RedisCacheSetupOptions',
  ],
  web: [
    'defineAuthService',
    'defineI18n',
    'defineErrorCatalog',
    'AuthServiceModule',
    'AuthServiceDefinition',
    'SigninServiceConfig',
    'ApplySigninResult',
    'CheckStatusResult',
    'AppErrorOptions',
    'Translate',
    'TranslateMessages',
    'TranslateParams',
    'LocaleLoader',
    'SetupTranslate',
    'StatusTone',
    'FilterFieldDef',
    'SelectOption',
    'SortDirection',
    'SortValue',
    'BootstrapSetupPage',
    'BootstrapSetupPageProps',
    'BootstrapSetupTexts',
    'BootstrapSetupValues',
    'CopyToClipboardResult',
    'HttpErrorInit',
    'GetUserAvatarUrlParams',
    'FormValidateResult',
    'FormValidate',
    'CacheApiState',
    'CacheApi',
    'errorInterceptor',
    'LanguageOption',
    'COUNTRY_CODES',
    'DEFAULT_COUNTRY_CODE',
    'DebouncedCallback',
    'RouteComponentRef',
    'PageRouteInput',
    'ExoticPageRouteInput',
    'GroupRouteInput',
    'RedirectRouteInput',
    'RoutePageMatch',
    'createMemoryStore',
    'DEFAULT_WEB_COLOR_THEME',
    'WEB_COLOR_THEMES',
    'WEB_COLOR_THEME_ATTRIBUTE',
    'MountWebAppOptions',
    'RenderWebOptions',
    'StartWebAppOptions',
    'defineWeb',
    'defineWebShell',
    'mountWebApp',
    'renderWeb',
    'startWebApp',
    'webLogger',
    'DefaultSearch',
    'SigninCheck',
    'dateRangeDays',
    'httpErrorInterceptor',
    'errorLogFilename',
    'Toast',
    'ToastApi',
    'AuthOptions',
    'AuthGuardOptions',
    'Navigate',
    'RenderResult',
    'ShellFactory',
    'defineShell',
    'ShellDefinition',
    'ShellOptions',
    'ShellContext',
    'AppAuthOptions',
    'PerformanceMonitorConfig',
  ],
}

const abbreviatedSuffix = /(?:Fn|Def|Ctx|Init)$/
// `Server` 是框架的核心领域对象，`ServerDefinition` 是它的输入契约；其余派生类型和
// 辅助能力不再重复包名，统一使用 ViewOf / EnvOf / StoresOf 这类职责名。
const serverDomainNames = new Set(['Server', 'ServerDefinition'])

for (const packageName of packages) {
  const { names } = collectPublicExports(packageName)
  const forbidden = new Set(legacyPublicNames[packageName] ?? [])

  for (const name of names) {
    if (forbidden.has(name)) {
      fail(`@taicode/common-${packageName} still exposes legacy name "${name}"`)
    }
    if (abbreviatedSuffix.test(name)) {
      fail(`@taicode/common-${packageName} exposes abbreviated name "${name}"`)
    }
    if (packageName === 'web' && (name.includes('Web') || name.includes('WEB'))) {
      fail(`@taicode/common-web exposes redundant Web name "${name}"`)
    }
    if (packageName === 'server' && name.startsWith('Server') && !serverDomainNames.has(name)) {
      fail(`@taicode/common-server exposes redundant Server-prefixed name "${name}"`)
    }
  }
}

assertNoExports(
  'server',
  path.join(repoRoot, 'packages', 'server', 'source', 'core', 'index.ts'),
  ['serverLayers'],
)
assertNoExports(
  'server',
  path.join(repoRoot, 'packages', 'server', 'source', 'index.ts'),
  [
    'defineCore',
    'createCoreContext',
    'defineStore',
    'defineConfig',
    'defineClient',
    'defineService',
    'defineStoreSeed',
    'loadEnvironment',
  ],
)
assertNoExports(
  'core',
  path.join(repoRoot, 'packages', 'core', 'source', 'redis', 'queue', 'index.ts'),
  ['test'],
)
const webContext = assertNoExports(
  'web',
  path.join(repoRoot, 'packages', 'web', 'source', 'core', 'index.ts'),
  [
    'planRoutes',
    'webLayers',
    'useOptionalAuth',
    'useOptionalCore',
    'useOptionalI18n',
    'AnyApp',
    'AnyAppDefinition',
    'AppLayer',
    'AppModule',
    'CompiledModuleDefinition',
    'createRouterRuntime',
    'defineModule',
    'getModuleDefinition',
    'isAccessDeniedError',
    'layers',
    'ModuleContext',
    'ModuleDefinition',
    'ModuleUses',
    'RouteMatch',
    'RoutePlanNode',
    'RouteRedirectMatch',
  ],
)

for (const group of barrelGroups) {
  const barrelPath = path.join(repoRoot, 'packages', 'web', 'source', group, 'index.ts')
  const sourceFile = webContext.program.getSourceFile(barrelPath)
  if (!sourceFile) continue
  const owners = new Map()

  for (const statement of sourceFile.statements) {
    if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue
    }
    if (statement.exportClause) continue

    const target = path.resolve(path.dirname(barrelPath), statement.moduleSpecifier.text)
    const targetFile = sourceExtensions
      .map(extension => target.replace(/\.js$/, extension))
      .find(candidate => fs.existsSync(candidate))
    if (!targetFile) continue

    const childSource = webContext.program.getSourceFile(targetFile)
    const childSymbol = childSource && webContext.checker.getSymbolAtLocation(childSource)
    if (!childSymbol) continue

    for (const symbol of webContext.checker.getExportsOfModule(childSymbol)) {
      const name = symbol.getName()
      const list = owners.get(name) ?? []
      list.push(statement.moduleSpecifier.text)
      owners.set(name, list)
    }
  }

  for (const [name, modules] of owners) {
    if (modules.length > 1) {
      fail(`${group} barrel exports "${name}" from multiple modules: ${modules.join(', ')}`)
    }
  }
}

if (errors.length > 0) {
  console.error('Public API check failed:')
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}

console.log('Public API check passed.')
