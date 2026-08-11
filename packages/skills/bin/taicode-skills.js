#!/usr/bin/env node

import { cp, readdir, realpath, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const skillNames = ['server-development', 'web-development', 'common-development', 'deployment-development']

function usage() {
  console.log(`Usage:
  taicode-skills list
  taicode-skills install <skill...> [--all] [--target <directory>]
  taicode-skills check`)
}

function fail(message) {
  console.error(`Error: ${message}`)
  process.exitCode = 1
}

function parseInstallArgs(args) {
  const names = []
  let target = '.github/skills'
  let installAll = false

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument === '--all') {
      installAll = true
    } else if (argument === '--target') {
      target = args[index + 1]
      index += 1
    } else if (argument.startsWith('--')) {
      throw new Error(`unknown option: ${argument}`)
    } else {
      names.push(argument)
    }
  }

  return { names: installAll ? skillNames : names, target }
}

async function assertProjectTarget(projectRoot, target) {
  const targetRoot = resolve(projectRoot, target)
  const projectRelative = relative(projectRoot, targetRoot)
  if (projectRelative.startsWith('..') || projectRelative.includes('/..')) {
    throw new Error('--target must be inside the current project')
  }
  return targetRoot
}

async function install(args) {
  const { names, target } = parseInstallArgs(args)
  if (names.length === 0) {
    throw new Error('choose at least one Skill or use --all')
  }

  const projectRoot = await realpath(process.cwd())
  const targetRoot = await assertProjectTarget(projectRoot, target)
  for (const name of names) {
    if (!skillNames.includes(name)) {
      throw new Error(`unknown Skill: ${name}`)
    }
    const source = join(packageRoot, name)
    const destination = join(targetRoot, name)
    await cp(source, destination, { recursive: true, force: true })
    console.log(`Installed ${name} -> ${relative(projectRoot, destination)}`)
  }
}

async function check() {
  for (const name of skillNames) {
    const skillFile = join(packageRoot, name, 'SKILL.md')
    const metadata = await stat(skillFile)
    if (!metadata.isFile()) throw new Error(`missing Skill entry: ${name}`)
  }
  console.log(`Checked ${skillNames.length} Skills.`)
}

const [command, ...args] = process.argv.slice(2)
try {
  if (command === 'list') {
    console.log(skillNames.join('\n'))
  } else if (command === 'install') {
    await install(args)
  } else if (command === 'check') {
    await check()
  } else {
    usage()
    if (command) process.exitCode = 1
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
