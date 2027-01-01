import { describe, expect, it } from 'vitest'

import type { RunOptions } from '../../cli/parse-arguments'

import { formatRecheckCommand } from '../../cli/format-recheck-command'

/**
 * Options of `mootant run src`.
 */
const OPTIONS: RunOptions = {
  paths: ['src'],
  verbose: false,
  format: 'text',
  mutantIds: [],
  all: false,
}

describe('formatRecheckCommand', () => {
  it.each<{ options: Partial<RunOptions>; command: string }>([
    { command: 'mootant run src', options: {} },
    {
      options: {
        mutantIds: ['survived0001'],
        reports: ['mootant.html'],
        format: 'agent',
        threshold: 80,
        since: 'main',
        verbose: true,
        all: true,
        ui: true,
      },
      command: 'mootant run src',
    },
    {
      options: {
        config: 'mootant.config.ts',
        paths: ['src', 'lib'],
        parallelUnits: true,
        incremental: true,
        preset: 'strict',
        fast: true,
      },
      command:
        'mootant run src lib --config mootant.config.ts --preset strict --fast --parallel-units --incremental',
    },
    {
      options: { typecheck: false, paths: ['src'] },
      command: 'mootant run src --no-typecheck',
    },
    {
      options: { mutantIds: ['survived0001'], since: 'main', cache: false },
      command: 'mootant run src --no-cache',
    },
    {
      options: {
        parallelUnits: false,
        incremental: false,
        paths: ['my src'],
        typecheck: false,
        cache: false,
        fast: false,
      },
      command:
        "mootant run 'my src' --no-fast --no-parallel-units --no-cache --no-incremental --no-typecheck",
    },
    { command: 'mootant run src --cache', options: { cache: true } },
  ])('formats $command', ({ options, command }) => {
    expect(formatRecheckCommand({ ...OPTIONS, ...options })).toBe(command)
  })
})
