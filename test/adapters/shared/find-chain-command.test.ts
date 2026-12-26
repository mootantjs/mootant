import { afterEach, describe, expect, it, vi } from 'vitest'

import { findChainCommand } from '../../../adapters/shared/find-chain-command'

/**
 * Takes a command whose binary is `run` and gives all it was handed.
 *
 * @param words - Words of the command.
 * @param exported - `NAME=value` words of each `export` before it.
 * @param before - Commands before it.
 * @returns The arguments, or null for another command.
 */
function readRun(
  words: readonly string[],
  exported: readonly (readonly string[])[],
  before: readonly (readonly string[])[],
): {
  exported: readonly (readonly string[])[]
  before: readonly (readonly string[])[]
  words: readonly string[]
} | null {
  return words[0] === 'run' ? { exported, before, words } : null
}

describe('findChainCommand', () => {
  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  it('hands the first command that the reader takes the exports and all commands before it', () => {
    expect(
      findChainCommand(
        [
          ['cd', 'packages/a'],
          ['export', 'A=1', 'B'],
          ['run', 'first'],
          ['run', 'second'],
        ],
        readRun,
      ),
    ).toStrictEqual({
      before: [
        ['cd', 'packages/a'],
        ['export', 'A=1', 'B'],
      ],
      words: ['run', 'first'],
      exported: [['A=1']],
    })
  })

  it('starts with the variables of the environment that the chain gets, which hand on a new value set alone', () => {
    vi.stubEnv('GIVEN', undefined)
    vi.stubEnv('LOCAL', undefined)

    expect(
      findChainCommand([['GIVEN=2', 'LOCAL=1'], ['run']], readRun, [
        ['GIVEN=1'],
      ]),
    ).toStrictEqual({
      exported: [['GIVEN=1'], ['GIVEN=2']],
      before: [['GIVEN=2', 'LOCAL=1']],
      words: ['run'],
    })
  })

  it('hands on each variable set alone before the command as an export of its own when an export before it named the name, with or without a value, or mootant inherits it, and keeps any other to the shell', () => {
    vi.stubEnv('INHERITED', 'old')
    vi.stubEnv('LOCAL', undefined)
    vi.stubEnv('NAMED', undefined)
    let chain = [
      ['export', 'NAMED'],
      ['LOCAL=1', 'NAMED=2', 'INHERITED=$LOCAL'],
      ['toString=1', 'constructor=2'],
      ['run'],
    ]

    expect(findChainCommand(chain, readRun)!.exported).toStrictEqual([
      [],
      ['NAMED=2'],
      ['INHERITED=$LOCAL'],
    ])
  })

  it('gives null when the reader takes no command', () => {
    expect(findChainCommand([['build'], ['export', 'A=1']], readRun)).toBeNull()
  })
})
