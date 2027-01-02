import { createClient } from '@hey-api/openapi-ts'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const specPath = join(packageRoot, '../server/output/openapi.json')
const outputPath = join(packageRoot, 'source/clients/demo')

async function main(): Promise<void> {
  console.log(`Generating API client from ${specPath}`)
  await createClient({
    input: specPath,
    output: outputPath,
    plugins: ['@hey-api/sdk', '@hey-api/typescript'],
  })
  console.log(`API client generated: ${outputPath}`)
}

main().catch((error: unknown) => {
  console.error('API client generation failed:', error)
  process.exit(1)
})
