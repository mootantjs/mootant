import { mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { BunHandle, BunState } from '../../adapters/bun/types/bun-handle'
import type { SwitchedFile } from '../../types/adapter/switched-file'

/**
 * Creates the handle of a session of Bun 1.5.0 in `/p`, for tests that fake the
 * test processes. They get their units in a variable.
 *
 * @param input - Test files and switched files of the session.
 * @param input.switched - Switched files of the context.
 * @param input.files - Absolute paths of the test files, in the order Bun runs
 *   them.
 * @returns Handle whose test processes run in a fresh work directory, which the
 *   caller removes, with a folder `report` for their reports.
 */
export async function createBunHandle(input: {
  switched: SwitchedFile[]
  files: string[]
}): Promise<BunHandle> {
  let workDirectory = await mkdtemp(path.join(tmpdir(), 'mootant-bun-'))
  await mkdir(path.join(workDirectory, 'report'))
  let state: BunState = {
    inputs: {
      tsconfigs: new Map(),
      packages: new Map(),
      sources: new Map(),
      paths: new Map(),
    },
    invocations: new WeakMap(),
    children: new Map(),
    warnings: new Map(),
    modules: new Map(),
    served: new Set(),
    dry: new Map(),
    plan: null,
    reports: 0,
    odd: null,
    count: 0,
  }
  return {
    runtime: {
      listConfig: path.join(workDirectory, 'list.toml'),
      unitConfig: path.join(workDirectory, 'unit.toml'),
      config: '/p/bunfig.toml',
      revision: '9749a871a',
      binary: '/b/bun',
      version: '1.5.0',
      macros: false,
      preloads: [],
      setup: [],
    },
    context: {
      files: input.switched,
      onOutput: () => {},
      concurrency: null,
      workDirectory,
      root: '/p',
    },
    order: input.files,
    groups: new Set(),
    commonjs: false,
    isolation: null,
    node: '/b/bun',
    args: ['test'],
    slots: null,
    restore: {},
    pipe: false,
    workers: 2,
    spares: 0,
    env: {},
    state,
  }
}
