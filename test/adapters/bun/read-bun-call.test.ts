import { afterEach, describe, expect, it, vi } from 'vitest'

import type { BunCommand } from '../../../adapters/bun/types/bun-command'

import { createWarning } from '../../../adapters/shared/create-warning'
import { parseCommand } from '../../../adapters/shared/parse-command'
import { readBunCall } from '../../../adapters/bun/read-bun-call'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Reads a command line of one simple command as a script gives it.
 *
 * @param command - Command line.
 * @param exported - `NAME=value` words of each `export` before it.
 * @returns What `readBunCall` reads.
 */
function read(
  command: string,
  exported: string[][] = [],
): ReturnType<typeof readBunCall> {
  return readBunCall(parseCommand(command, KEPT)[0]!, exported)
}

describe('readBunCall', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each<[string, Partial<BunCommand>]>([
    ['bun test', {}],
    ['bun test test', { after: ['test'] }],
    ['npx --yes bun test src', { after: ['src'] }],
    ['node_modules/.bin/bun test', { binary: 'node_modules/.bin/bun' }],
    ["npx './$a/bun.exe' test", { binary: './$a/bun.exe' }],
    ['bun.exe test', { binary: 'bun.exe' }],
    [
      'bun --smol --env-file=.env.test test -t name',
      { before: ['--smol', '--env-file=.env.test'], after: ['-t', 'name'] },
    ],
    ['bun --cwd=app test', { before: ['--cwd=app'] }],
    ['bun --unknown test', { before: ['--unknown'] }],
    ["bun test 'src/*.ts'", { after: [`src/${KEPT}*.ts`] }],
    [
      'TZ=UTC cross-env NODE_ENV=x bun test',
      { env: { NODE_ENV: 'x', TZ: 'UTC' } },
    ],
  ])('reads %s as a call', (command, call) => {
    expect(read(command)).toStrictEqual({
      diagnostics: [],
      binary: 'bun',
      before: [],
      after: [],
      env: {},
      ...call,
    })
  })

  it.each([
    ['~/.bun/bin/bun test', '/home/me/.bun/bin/bun'],
    ['$HOME/.bun/bin/bun test', '/home/me/.bun/bin/bun'],
    [`"\${TOOLS}/$GONE/bun" test`, '/opt/tools//bun'],
    ["'$HOME/bun' test", '$HOME/bun'],
    ['./~/bun test', './~/bun'],
    ['"~/bun" test', '~/bun'],
    ['TOOLS=./other $TOOLS/bun test', '/opt/tools/bun'],
    ['cross-env GONE=./other $GONE/bun test', '/bun'],
  ])('finds the binary of %s where the shell does', (command, binary) => {
    vi.stubEnv('HOME', '/home/me')
    vi.stubEnv('GONE', undefined)

    expect(read(command, [['TOOLS=/opt/tools']])).toMatchObject({ binary })
  })

  it.each([
    'bun',
    'bun run test',
    'bun --bun run test',
    'bun build test',
    'bun ./test',
    'bun --cwd app test',
    'bun --cwd test server.ts',
    'bun --preload ./setup.ts test',
    'bun -r ./setup.ts test',
    'bunx vitest test',
    'node test',
    'npm test',
  ])('reads no call in %s, where Bun runs something else', command => {
    expect(read(command)).toBeNull()
  })

  it.each(['bun --cwd test test', 'bun --conditions bun test'])(
    'reads no call in %s, though Bun runs the tests there',
    command => {
      expect(read(command)).toBeNull()
    },
  )

  it('hands the call the variables that the script exports before it, with the warnings about them', () => {
    expect(read('B=$A bun test', [['A=1'], ['C=$(date)']])).toStrictEqual({
      diagnostics: [
        createWarning(
          'mootant cannot expand the value of C in the test command, so it keeps it as written; give C in the env option of the adapter.',
        ),
      ],
      env: { C: '$(date)', A: '1', B: '1' },
      binary: 'bun',
      before: [],
      after: [],
    })
  })
})
