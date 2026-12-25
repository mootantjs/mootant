import bun from 'bun'

import type { BunHelperRequest } from '../types/bun-helper-request'

import { readBunConfig } from './read-bun-config'

readBunConfig(bun, JSON.parse(process.argv[2]!) as BunHelperRequest)
