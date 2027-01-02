#!/usr/bin/env node

import { runCommand } from '@taicode/common-command'

import { demoCommand } from './app.js'

process.exitCode = await runCommand(demoCommand)
