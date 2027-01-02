import {
  writeFile,
  realpath,
  mkdtemp,
  symlink,
  rename,
  rm,
} from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { BunRuntime } from '../../../adapters/bun/types/bun-runtime'
import type { CacheInputs } from '../../../types/adapter/cache-inputs'
import type { BunFlags } from '../../../adapters/bun/types/bun-flags'

import { getBunCacheInputs } from '../../../adapters/bun/get-bun-cache-inputs'
import { createDigest } from '../../../core/cache/create-digest'

/**
 * Temporary directory of the current test, the root of a project.
 */
let root = ''

/**
 * Makes what a session knows of the project's Bun.
 *
 * @param fields - What differs from a Bun in the root and no preload.
 * @returns The Bun and its config.
 */
function createRuntime(fields: Partial<BunRuntime> = {}): BunRuntime {
  return {
    config: path.join(root, 'bunfig.toml'),
    binary: path.join(root, 'bun'),
    unitConfig: '/w/unit.json',
    listConfig: '/w/list.json',
    version: '1.5.0',
    revision: 'abc',
    macros: false,
    preloads: [],
    setup: [],
    ...fields,
  }
}

/**
 * Makes the words of a test command.
 *
 * @param fields - What differs from a plain `bun test`.
 * @returns The words, sorted by their use.
 */
function createFlags(fields: Partial<BunFlags> = {}): BunFlags {
  return {
    parallel: false,
    diagnostics: [],
    processes: null,
    isolation: null,
    preloads: [],
    config: null,
    folder: null,
    choice: [],
    before: [],
    after: [],
    files: [],
    ...fields,
  }
}

/**
 * Lists what the verdicts of a session depend on.
 *
 * @param fields - What differs from a plain `bun test`.
 * @param bun - Path at which mootant found Bun, when not that of the binary.
 * @returns Files, settings and environment.
 */
function getInputs(
  fields: Partial<Parameters<typeof getBunCacheInputs>[0]> = {},
  bun = path.join(root, 'bun'),
): CacheInputs {
  return getBunCacheInputs({
    runtime: createRuntime(),
    flags: createFlags(),
    project: {},
    set: {},
    root,
    bun,
    ...fields,
  })
}

/**
 * Lists the files that the verdicts depend on, those in the project.
 *
 * @param inputs - What the verdicts depend on.
 * @returns Their paths from the root of the project.
 */
function listFiles(inputs: CacheInputs): string[] {
  return inputs.files
    .filter(file => file.startsWith(root + path.sep))
    .map(file => path.relative(root, file))
}

describe('getBunCacheInputs', () => {
  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-cache-')))
    await writeFile(path.join(root, 'bun'), '')
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('names the binary, the config and the tsconfig.json or jsconfig.json of the root, which may be missing', () => {
    expect(listFiles(getInputs())).toStrictEqual([
      'bun',
      'bunfig.toml',
      'jsconfig.json',
      'tsconfig.json',
    ])
  })

  it('names the binary once when a link leads to it, and beside a shim that starts another one', async () => {
    let link = path.join(root, 'link')
    let shim = path.join(root, 'shim')
    await symlink(path.join(root, 'bun'), link)
    await writeFile(shim, '')

    expect(listFiles(getInputs({}, link))).toStrictEqual([
      'bunfig.toml',
      'jsconfig.json',
      'link',
      'tsconfig.json',
    ])
    expect(listFiles(getInputs({}, shim))).toStrictEqual([
      'bun',
      'bunfig.toml',
      'jsconfig.json',
      'shim',
      'tsconfig.json',
    ])
  })

  it('names the files of --env-file and of --tsconfig-override, with what the latter extends', async () => {
    await writeFile(
      path.join(root, 'test.json'),
      '{ "extends": "./base.json" }',
    )
    await writeFile(path.join(root, 'base.json'), '{}')
    let inputs = getInputs({
      flags: createFlags({
        after: ['--env-file= a.env,,b.env ', '--env-file', '../c.env'],
        before: ['--tsconfig-override', 'test.json'],
      }),
    })

    expect(listFiles(inputs)).toStrictEqual([
      'a.env',
      'b.env',
      'base.json',
      'bun',
      'bunfig.toml',
      'jsconfig.json',
      'test.json',
      'tsconfig.json',
    ])
    expect(inputs.files).toContain(path.resolve(root, '../c.env'))
    expect(inputs.files).not.toContain(root)
  })

  it('tells the settings, with the variables that change verdicts whether a test reads them or not', () => {
    let { environment, settings } = getInputs({
      project: {
        BUN_DEBUG_QUIET_LOGS: '0',
        FORCE_COLOR: '1',
        NODE_PORT: '80',
        NO_COLOR: '1',
        PORT: '80',
        MODE: 'a',
        TZ: 'UTC',
      },
      set: { MODE: 'a' },
    })

    expect(settings).toStrictEqual({
      variables: [
        ['BUN_DEBUG_QUIET_LOGS', expect.any(String)],
        ['FORCE_COLOR', expect.any(String)],
        ['NODE_PORT', expect.any(String)],
        ['NO_COLOR', expect.any(String)],
        ['PORT', expect.any(String)],
        ['TZ', expect.any(String)],
      ],
      env: { MODE: 'a' },
      flags: [[], []],
      revision: 'abc',
      parallel: false,
      preloads: [],
    })
    expect(Object.keys(environment!['']!).toSorted()).toStrictEqual([
      '*',
      'BUN_DEBUG_QUIET_LOGS',
      'FORCE_COLOR',
      'MODE',
      'NODE_PORT',
      'NO_COLOR',
      'PORT',
      'TZ',
      'names=',
    ])
  })

  it.each([
    [
      'the script that started mootant, which Bun notes for its children',
      { BUN_INTERNAL_SCRIPTS_OF_COMMANDS: 'run:7:/p/mutate' },
    ],
    [
      'BUN_OPTIONS as it is written, whose words count as flags',
      { BUN_OPTIONS: '--bail' },
    ],
  ])('leaves out %s', (_what, project) => {
    expect(getInputs({ project }).settings).toStrictEqual(getInputs().settings)
  })

  it.each([
    [true, ['*', 'names=']],
    [false, ['*', 'JEST_WORKER_ID', 'names=']],
  ])(
    'counts a number of a process of the shell only when Bun sets none itself, with --parallel %s',
    (parallel, names) => {
      let { environment } = getInputs({
        project: { JEST_WORKER_ID: '1' },
        flags: createFlags({ parallel }),
      })

      expect(Object.keys(environment!['']!).toSorted()).toStrictEqual(names)
    },
  )

  it.each<[string, Partial<Parameters<typeof getBunCacheInputs>[0]>]>([
    ['the variables that change verdicts', { project: { TZ: 'UTC' } }],
    ['the variables that the command sets', { set: { MODE: 'a' } }],
    ['the flags', { flags: createFlags({ after: ['--timeout=7000'] }) }],
    [
      'the flags before the word test',
      { flags: createFlags({ before: ['--define=A=1'] }) },
    ],
    ['the preloads', { runtime: createRuntime({ preloads: ['./a.ts'] }) }],
    [
      'whether the processes have numbers',
      { flags: createFlags({ parallel: true }) },
    ],
  ])('changes with %s', (_what, fields) => {
    expect(createDigest(getInputs(fields).settings)).not.toBe(
      createDigest(getInputs().settings),
    )
  })

  it('keeps its settings when the project moves', async () => {
    /**
     * Reads the settings of a project whose command and preload name its root.
     *
     * @returns What the verdicts depend on besides files and variables.
     */
    function getSettings(): unknown {
      let after = [`--env-file=${path.join(root, 'a.env')}`]
      let { settings } = getInputs({
        runtime: createRuntime({ preloads: [path.join(root, 'setup.ts')] }),
        flags: createFlags({ after }),
      })
      return settings
    }
    let before = getSettings()
    let moved = `${root}-moved`
    await rename(root, moved)
    root = moved

    expect(getSettings()).toStrictEqual(before)
  })
})
