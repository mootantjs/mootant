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
        format: 'agent',
        threshold: 80,
        since: 'main',
        verbose: true,
        cache: false,
        html: true,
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
  ])('formats $command', ({ options, command }) => {
    expect(formatRecheckCommand({ ...OPTIONS, ...options })).toBe(command)
  })
})
