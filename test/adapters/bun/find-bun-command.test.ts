import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { BunCommand } from '../../../adapters/bun/types/bun-command'

import { findBunCommand } from '../../../adapters/bun/find-bun-command'
import { createWarning } from '../../../adapters/shared/create-warning'
import { writePackage } from '../../helpers/write-package'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Makes what the search gives for a command.
 *
 * @param fields - What differs from plain `bun test`, without words, variables
 *   and warnings.
 * @returns What `findBunCommand` resolves with.
 */
function createCall(fields: Partial<BunCommand> = {}): BunCommand {
  return {
    diagnostics: [],
    binary: 'bun',
    before: [],
    after: [],
    env: {},
    ...fields,
  }
}

describe('findBunCommand', () => {
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'mootant-command-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('reads the first test script whose chain calls bun test', async () => {
    await writePackage(root, {
      scripts: {
        'test:unit': 'export TZ=UTC && MODE=a bun --smol test src > out.txt',
        'test:e2e': 'bun test e2e',
        test: 'bun run test:unit',
        'test:types': 'tsc',
      },
    })

    await expect(findBunCommand(root, undefined)).resolves.toStrictEqual(
      createCall({
        env: { MODE: 'a', TZ: 'UTC' },
        before: ['--smol'],
        after: ['src'],
      }),
    )
  })

  it('passes over the test scripts that do not call it, with a warning', async () => {
    await writePackage(root, {
      scripts: { 'test:unit': 'bun test unit', test: 'eslint . && tsc' },
    })

    await expect(findBunCommand(root, undefined)).resolves.toStrictEqual(
      createCall({
        diagnostics: [
          createWarning(
            "mootant finds no call of bun test in the test script test, so it runs the tests of the script test:unit; set the bun adapter's command option to run others.",
          ),
        ],
        after: ['unit'],
      }),
    )
  })

  it('takes the command of the options over the scripts, without its redirects and with the marks of its words', async () => {
    await writePackage(root, { scripts: { test: 'bun test unit' } })

    await expect(
      findBunCommand(root, "export A=1 && bun test 'a*' 2>&1"),
    ).resolves.toStrictEqual(
      createCall({ after: [`a${KEPT}*`], env: { A: '1' } }),
    )
  })

  it.each([
    [
      'src/*.ts src/a.test.ts',
      [`src/${KEPT}$b.test.ts`, 'src/a.test.ts', 'src/a.test.ts'],
    ],
    [
      '--path-ignore-patterns src/*.ts',
      ['--path-ignore-patterns', `src/${KEPT}$b.test.ts`, 'src/a.test.ts'],
    ],
    ["'src/*.ts' -t 'a{b,c}'", [`src/${KEPT}*.ts`, '-t', `a${KEPT}{b,c}`]],
    ['src lib/*.ts ./src/a.test.ts', ['src', 'lib/*.ts', './src/a.test.ts']],
    [
      'src/*.test.{ts,tsx}',
      [`src/${KEPT}$b.test.ts`, 'src/a.test.ts', 'src/c.test.tsx'],
    ],
    ['{a,b{1,2}}/{,c}', ['a/', 'a/c', 'b1/', 'b1/c', 'b2/', 'b2/c']],
    ['{a}/{}', ['{a}/{}']],
  ])(
    'gives Bun the words that a shell makes of %s, in a script and in the command of the options',
    async (words, after) => {
      await mkdir(path.join(root, 'src'))
      await Promise.all(
        ['c.test.tsx', 'a.test.ts', '$b.test.ts'].map(file =>
          writeFile(path.join(root, 'src', file), ''),
        ),
      )
      await writePackage(root, { scripts: { test: `bun test ${words}` } })
      let call = createCall({ after })

      await expect(findBunCommand(root, undefined)).resolves.toStrictEqual(call)
      await expect(
        findBunCommand(root, `bun test ${words}`),
      ).resolves.toStrictEqual(call)
    },
  )

  it('expands the words before test, too', async () => {
    await mkdir(path.join(root, 'setup'))
    await writeFile(path.join(root, 'setup/b.ts'), '')
    await writeFile(path.join(root, 'setup/a.ts'), '')

    await expect(
      findBunCommand(root, 'bun --preload=./setup/{a,b}.ts test src'),
    ).resolves.toStrictEqual(
      createCall({
        before: ['--preload=./setup/a.ts', '--preload=./setup/b.ts'],
        after: ['src'],
      }),
    )
  })

  it.each([
    'vitest run',
    'bun run test',
    'bun test && bun test e2e',
    'tsc && bun test',
    'bun test $(ls src)',
    '',
  ])('refuses %j as the command of the options', async command => {
    await expect(findBunCommand(root, command)).rejects.toThrow(
      new Error(
        `The command option of the bun adapter must run bun test and nothing else: ${command}.`,
      ),
    )
  })

  it.each([
    ['bun test && echo done', 'echo'],
    ['bun run ./generate.ts && bun test', 'bun run'],
    ['bun --bun build x.ts && bun test', 'bun --bun build'],
    ['bun --cwd packages/core test && bun test', 'bun --cwd packages/core'],
    [
      'bun run --workspaces --if-present test && bun test ./tools',
      'bun run --workspaces --if-present test',
    ],
    ["pnpm -r test && bun test '$('", 'pnpm -r test'],
    ['bunx tsc && bun test', 'bunx'],
    ['bun && bun test', 'bun'],
    ['MODE=a && bun test', 'MODE='],
    ["'$TOOL' && bun test", '$TOOL'],
    ["bun run --parallel 'bun test' ./smoke.js", 'smoke.js'],
    ["bun run --sequential ./scripts/*.ts 'bun test'", '*.ts'],
    ['npm publish && bun test', 'npm'],
    ['export -p && bun test', 'export -p'],
    ['bun test `ls src`', '`ls'],
    ['bun --smol test <(ls)', '<(ls)'],
  ])('refuses the test script %s, naming %s', async (test, other) => {
    await writePackage(root, { scripts: { test } })

    await expect(findBunCommand(root, undefined)).rejects.toThrow(
      new Error(
        `The test script test of ${root} runs ${other} besides bun test; set the bun adapter's command option to the bun test command alone.`,
      ),
    )
  })

  it('takes what quotes keep for text, not for a substitution or a redirect', async () => {
    await expect(
      findBunCommand(
        root,
        "bun test -t '$(cat a) \\`b`' \\`c 'a<(b' '<App/>' >out",
      ),
    ).resolves.toStrictEqual(
      createCall({
        after: [
          '-t',
          `${KEPT}$(cat a) \\${KEPT}\`b${KEPT}\``,
          `${KEPT}\`c`,
          `a${KEPT}<(b`,
          `${KEPT}<App/${KEPT}>`,
        ],
      }),
    )
  })

  it('refuses a test script whose script gets the variables of a file', async () => {
    await writePackage(root, {
      scripts: {
        test: 'bun --env-file=.env.ci run test:unit',
        'test:unit': 'bun test',
      },
    })

    await expect(findBunCommand(root, undefined)).rejects.toThrow(
      new Error(
        `The test script test of ${root} runs bun --env-file=.env.ci run test:unit besides bun test; set the bun adapter's command option to the bun test command alone.`,
      ),
    )
  })

  it('refuses a test script with several calls, saying how many', async () => {
    await writePackage(root, {
      scripts: { test: 'tsc && bun test a && bun test b && bun test c' },
    })

    await expect(findBunCommand(root, undefined)).rejects.toThrow(
      new Error(
        `The test script test of ${root} runs bun test 3 times; set the bun adapter's command option to the bun test command to mutate against.`,
      ),
    )
  })

  it('refuses a test script that passes arguments to another one', async () => {
    await writePackage(root, {
      scripts: { test: 'bun run unit --bail src', unit: 'bun test' },
    })

    await expect(findBunCommand(root, undefined)).rejects.toThrow(
      new Error(
        `The test script test of ${root} passes arguments to the script unit; set the bun adapter's command option to the bun test command.`,
      ),
    )
  })

  it.each([
    ['cd packages/a && bun test', 'packages/a'],
    ['cd packages && cd a && bun test && tsc', 'packages/a'],
    ['bun --cwd=packages/a test', 'packages/a'],
    ['cd packages && bun test --cwd ./a', 'packages/a'],
    ['cd packages/a && bun test && cd ../b && bun test', 'packages/a'],
  ])(
    'refuses %s, which runs in another folder, before it asks for another command',
    async (test, folder) => {
      let error = new Error(
        `The bun test command runs in ${folder}; run mootant in that folder, with a configuration file of its own there, or set the bun adapter's command option to a bun test command that runs in the root.`,
      )
      await writePackage(root, { scripts: { test } })

      await expect(findBunCommand(root, undefined)).rejects.toThrow(error)
      await expect(findBunCommand(root, test)).rejects.toThrow(error)
    },
  )

  it.each([
    ['./tools/bun test', 'tools/bun'],
    ['cd tools && ./bun test --cwd=..', 'tools/bun'],
    ['cd tools && ../bun --cwd=.. test', 'bun'],
    ['cd tools && bun test --cwd=..', null],
  ])(
    'finds the binary of %s from the folder of the shell',
    async (test, binary) => {
      await writePackage(root, { scripts: { test } })

      await expect(findBunCommand(root, undefined)).resolves.toMatchObject({
        binary: binary === null ? 'bun' : path.join(root, binary),
      })
    },
  )

  it('refuses a cd without a folder, which leads to the home directory', async () => {
    await expect(findBunCommand(root, 'cd && bun test')).rejects.toThrow(
      'The bun test command runs in ',
    )
  })

  it('goes back to the root after another script that changes the folder', async () => {
    await writePackage(root, {
      scripts: {
        build: 'cd packages/ui && vite build',
        test: 'bun run build && bun test',
      },
    })

    await expect(findBunCommand(root, undefined)).rejects.toThrow(
      new Error(
        `The test script test of ${root} runs vite besides bun test; set the bun adapter's command option to the bun test command alone.`,
      ),
    )

    await writePackage(root, {
      scripts: { unit: 'cd . && bun test', test: 'bun run unit' },
    })

    await expect(findBunCommand(root, undefined)).resolves.toMatchObject({
      diagnostics: [],
    })
  })

  it.each([
    'cd . && bun test',
    'bun --cwd=. test',
    'bun test && cd src',
    'cd a && cd .. && bun test',
  ])('takes the call of %s as one in the root', async test => {
    await writePackage(root, { scripts: { test } })

    await expect(findBunCommand(root, undefined)).resolves.toMatchObject({
      diagnostics: [],
    })
  })

  it('names the folders below the root whose test scripts call it when none of the root does', async () => {
    await writePackage(root, { scripts: { test: 'turbo test' } })
    await Promise.all(
      ['a', 'b'].map(folder =>
        writePackage(path.join(root, 'packages', folder), {
          scripts: { test: 'bun test' },
        }),
      ),
    )

    await expect(findBunCommand(root, undefined)).rejects.toThrow(
      new Error(
        `mootant finds no call of bun test in the test scripts of ${root}, only in those of packages/a and packages/b; run mootant in such a folder, with a configuration file of its own there, or set the bun adapter's command option.`,
      ),
    )
  })

  it('runs plain bun test when no script calls it, with a warning when the root has test scripts', async () => {
    await writePackage(root, { scripts: { build: 'tsc' } })

    await expect(findBunCommand(root, undefined)).resolves.toStrictEqual(
      createCall(),
    )

    await writePackage(root, { scripts: { test: 'make test' } })

    await expect(findBunCommand(root, undefined)).resolves.toStrictEqual(
      createCall({
        diagnostics: [
          createWarning(
            "mootant cannot read how the test scripts run Bun, so it runs plain bun test; set the bun adapter's command option to the bun test command.",
          ),
        ],
      }),
    )
  })
})
