import { generateOpenApi } from '@taicode/common-server'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { server } from '../source/server.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function main(): Promise<void> {
  const spec = await generateOpenApi(server)
  const outputDir = resolve(process.cwd(), 'output')
  const outputPath = join(outputDir, 'openapi.json')

  await mkdir(outputDir, { recursive: true })
  await writeFile(outputPath, JSON.stringify(spec, null, 2), 'utf8')

  const endpointCount = isRecord(spec.paths) ? Object.keys(spec.paths).length : 0
  console.log(`OpenAPI generated: ${outputPath} (${endpointCount} paths)`)
}

main().catch((error: unknown) => {
  console.error('OpenAPI build failed:', error)
  process.exit(1)
})
