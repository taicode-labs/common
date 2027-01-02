#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const source = path.join(root, 'packages/console/.env.example')
const target = path.join(root, 'packages/console/.env.local')

if (!fs.existsSync(target)) {
  fs.copyFileSync(source, target)
  console.log('Created packages/console/.env.local')
}

console.log('Demo configuration is ready.')
console.log('Run "pnpm dev" to start demo-service and demo-web together.')
