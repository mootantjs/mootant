import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  findTestScriptCommand,
  readTestScripts,
  readTestChains,
} from '../../../adapters/shared/read-test-scripts'
import { parseCommand } from '../../../adapters/shared/parse-command'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Byte order mark that may start a file.
 */
const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff)

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Finds the first command that starts with `run`, as the scripts of a fresh
 * project run it, with what it gets.
 *
 * @param scripts - Scripts of its `package.json`.
 * @returns The command with the exports and the commands before it, as text, or
 *   null.
 */
async function findRun(scripts: Record<string, string>): Promise<{
  exported: string[]
  before: string[]
  words: string
} | null> {
  await createProject({ scripts })
  return findTestScriptCommand(root, (words, exported, before) =>
    words[0] === 'run' ?
      {
        exported: exported.map(group => group.join(' ')),
        before: before.map(command => command.join(' ')),
        words: words.join(' '),
      }
    : null,
  )
}

/**
 * Writes the `package.json` of a fresh temporary project.
 *
 * @param manifest - Text of the file, or an object written as JSON.
 * @returns Absolute path of the project.
 */
async function createProject(manifest: object | string): Promise<string> {
  root = await mkdtemp(path.join(tmpdir(), 'mootant-scripts-'))
  await writeFile(
    path.join(root, 'package.json'),
    typeof manifest === 'string' ? manifest : JSON.stringify(manifest),
  )
  return root
}

describe('readTestScripts', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('lists the test script first, then other test scripts and what they run', async () => {
    await createProject({
      scripts: Object.fromEntries<unknown>([
        ['test:types', 'check-dts'],
        ['test_e2e', 'playwright test'],
        ['testing', 'not a test script'],
        ['unit', 'vitest run'],
        ['test', 'NODE_ENV=test cross-env CI=1 pnpm run unit && npm t'],
        ['build', 'vite build'],
        ['lint', 'eslint .'],
        ['loop', 'pnpm loop'],
        ['test-lint', 'yarn lint; bun run-script loop | npm run missing'],
        ['other', 42],
      ]),
    })

    await expect(readTestScripts(root)).resolves.toStrictEqual([
      'NODE_ENV=test cross-env CI=1 pnpm run unit && npm t',
      'check-dts',
      'playwright test',
      'yarn lint; bun run-script loop | npm run missing',
      'vitest run',
      'eslint .',
      'pnpm loop',
    ])
  })

  it('follows pnpm patterns and the patterns of npm-run-all', async () => {
    await createProject({
      scripts: Object.fromEntries([
        ['test', 'pnpm run "/^check:/" && pnpm run /(/ && pnpm --silent'],
        ['check:a', 'run-s "spec:*" -- --flag'],
        ['check:b', 'run-p "e2e.*"'],
        ['spec:one', 'node --test'],
        ['spec:one:deep', 'never'],
        ['e2e.x', 'escaped dot'],
        ['e2eYx', 'not matched'],
        ['unused', 'npm-run-all spec:one'],
      ]),
    })

    await expect(readTestScripts(root)).resolves.toStrictEqual([
      'pnpm run "/^check:/" && pnpm run /(/ && pnpm --silent',
      'run-s "spec:*" -- --flag',
      'run-p "e2e.*"',
      'node --test',
      'escaped dot',
    ])
  })

  it('takes a command of Bun for itself rather than for a script of its name, but bun run for the script', async () => {
    await createProject({
      scripts: Object.fromEntries([
        ['test:all', 'bun run check && bun --bun test ./src && bun build x.ts'],
        ['check', 'bun run --silent build'],
        ['build', 'tsc'],
      ]),
    })

    await expect(readTestScripts(root)).resolves.toStrictEqual([
      'bun run check && bun --bun test ./src && bun build x.ts',
      'bun run --silent build',
      'tsc',
    ])

    await rm(root, { recursive: true })
    await createProject({
      scripts: {
        'test:all': 'bun --bun build x.ts && bun test unit && bun lint',
        lint: 'eslint .',
        test: 'bun ci',
        unit: 'mocha',
        build: 'tsc',
        ci: 'never',
      },
    })

    await expect(readTestScripts(root)).resolves.toStrictEqual([
      'bun ci',
      'bun --bun build x.ts && bun test unit && bun lint',
      'eslint .',
    ])
  })

  it('reads a package.json that starts with a byte order mark', async () => {
    await createProject(`${BYTE_ORDER_MARK}{"scripts":{"test":"vitest run"}}`)

    await expect(readTestScripts(root)).resolves.toStrictEqual(['vitest run'])
  })

  it('lists nothing without scripts or a readable package.json', async () => {
    await createProject({ name: 'empty' })

    await expect(readTestScripts(root)).resolves.toStrictEqual([])

    await rm(root, { recursive: true })
    await createProject('{ broken')

    await expect(readTestScripts(root)).resolves.toStrictEqual([])
    await expect(
      readTestScripts(path.join(root, 'missing')),
    ).resolves.toStrictEqual([])
  })
})

describe('readTestChains', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('lists each test script with its commands, the test script first, and the commands of the scripts a command runs in its place, after the variables of that command', async () => {
    await createProject({
      scripts: Object.fromEntries<unknown>([
        ['test:unit', 'mocha --recursive'],
        ['lint', 'eslint . && tsc'],
        ['test', 'npm run lint && NODE_ENV=test pnpm run test:unit; echo done'],
        ['test:e2e', 'run-s "e2e:*" -- --flag'],
        ['e2e:a', 'cypress run'],
        ['e2e:b', 'node e2e.js | tee out.txt'],
        ['build', 'vite build'],
        ['other', 42],
      ]),
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['eslint', '.'],
          ['tsc'],
          ['export', 'NODE_ENV=test'],
          ['mocha', '--recursive'],
          ['echo', 'done'],
        ],
        misread: null,
        passed: null,
        name: 'test',
      },
      {
        chain: [['mocha', '--recursive']],
        name: 'test:unit',
        misread: null,
        passed: null,
      },
      {
        chain: [
          ['cypress', 'run'],
          ['node', 'e2e.js'],
          ['tee', 'out.txt'],
        ],
        name: 'test:e2e',
        passed: 'e2e:a',
        misread: null,
      },
    ])
  })

  it('keeps a command that runs no script of the package', async () => {
    await createProject({
      scripts: {
        test: 'pnpm mocha && npm run missing && pnpm run /(/ && yarn exec mocha',
        unit: 'never',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['pnpm', 'mocha'],
          ['npm', 'run', 'missing'],
          ['pnpm', 'run', '/(/'],
          ['yarn', 'exec', 'mocha'],
        ],
        misread: null,
        passed: null,
        name: 'test',
      },
    ])
  })

  it('keeps the own commands of a package manager that run a program, and starts a script of the same name only with run', async () => {
    let own = [
      'pnpm exec mocha',
      'pnpm dlx mocha',
      'npm exec mocha',
      'npm x mocha',
      'yarn exec mocha',
      'yarn node a.js',
      'bun x mocha',
    ]
    await createProject({
      scripts: {
        test: [...own, 'pnpm node', 'pnpm run exec', 'yarn dlx'].join(' && '),
        node: 'by node',
        exec: 'by exec',
        dlx: 'by dlx',
        x: 'by x',
      },
    })
    let [test] = await readTestChains(root)

    expect(test!.chain.map(words => words.join(' '))).toStrictEqual([
      ...own,
      'by node',
      'by exec',
      'by dlx',
    ])
  })

  it('splits commands and words as the shell does and marks what quotes keep', async () => {
    await createProject({
      scripts: {
        test: `mocha --grep 'a && b' "$NAME" '$KEEP' 'test/*.js' && pnpm run "/^unit/"`,
        unit: 'mocha "spec/**/*.js"',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          [
            'mocha',
            '--grep',
            'a && b',
            '$NAME',
            `${KEPT}$KEEP`,
            `test/${KEPT}*.js`,
          ],
          ['mocha', `spec/${KEPT}*${KEPT}*/${KEPT}*.js`],
        ],
        misread: null,
        passed: null,
        name: 'test',
      },
    ])
  })

  it('reads a script once for each command that runs it, and ends chains of scripts that run each other', async () => {
    await createProject({
      scripts: {
        test: 'run-s first second && npm run loop',
        loop: 'npm run back && lint',
        first: 'npm run shared',
        second: 'yarn shared',
        back: 'npm test',
        shared: 'mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [['mocha'], ['mocha'], ['lint']],
        misread: 'npm test',
        passed: null,
        name: 'test',
      },
    ])
  })

  it('sets each variable of a command that runs a script with an export of its own before the chain of that script, in order and without cross-env, nested scripts too', async () => {
    await createProject({
      scripts: {
        mid: "export D=2; E=3; F='$G' pnpm unit && tsc",
        test: 'A=1 cross-env B=$C npm run mid',
        unit: 'H=4 mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['export', 'A=1'],
          ['export', 'B=$C'],
          ['export', 'D=2'],
          ['E=3'],
          ['export', `F=${KEPT}$G`],
          ['H=4', 'mocha'],
          ['tsc'],
        ],
        misread: null,
        passed: null,
        name: 'test',
      },
    ])
  })

  it('sets the variables of a command again before the chain of each script it runs, but for a script that only exports', async () => {
    await createProject({
      scripts: {
        test: 'A=1 run-s first second third',
        second: 'export A=3 && tsc',
        first: 'export A=2',
        third: 'mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['export', 'A=1'],
          ['export', 'A=3'],
          ['tsc'],
          ['export', 'A=1'],
          ['mocha'],
        ],
        misread: null,
        passed: null,
        name: 'test',
      },
    ])
  })

  it('adds nothing for a script that only sets variables, with export or alone, nor for the variables of the command that runs it, since the shell keeps them to that script', async () => {
    await createProject({
      scripts: {
        test: 'A=1 npm run env && B=2 pnpm vars && npm run outer && npm run noop && mocha',
        vars: 'export C=3; D=4',
        outer: 'npm run env',
        env: 'export E=5',
        noop: '',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      { chain: [['mocha']], misread: null, name: 'test', passed: null },
    ])
  })

  it.each<[string, string | null]>([
    ['npm run unit -- --grep x', 'unit'],
    ['npm run unit -- --watch', 'unit'],
    ['npm run unit x', 'unit'],
    ['npm run-script unit A=1', 'unit'],
    ['npm run unit --silent', null],
    ['npm run unit --', null],
    ['npm run unit 2>&1', null],
    ['npm run unit x 2>&1', 'unit'],
    ['pnpm unit --grep x', 'unit'],
    ['pnpm unit > out.txt', null],
    ['pnpm --silent run unit', null],
    ['yarn unit --', 'unit'],
    ['bun run unit x', 'unit'],
    ['bun unit x', 'unit'],
    ['run-s unit -- --grep x', 'unit'],
    ['run-s unit -- 2>/dev/null', null],
    ['run-p unit --print-label', null],
    ['npm-run-all unit --', null],
    ["pnpm unit '<App/>'", 'unit'],
    ["run-s unit -- '>out'", 'unit'],
  ])(
    'notes whether %s passes arguments to the script it runs',
    async (test, passed) => {
      await createProject({ scripts: { unit: 'mocha', test } })

      await expect(readTestChains(root)).resolves.toStrictEqual([
        { chain: [['mocha']], misread: null, name: 'test', passed },
      ])
    },
  )

  it('keeps bun test as a command that runs no script and passes none arguments, but reads bun run test', async () => {
    await createProject({
      scripts: {
        'test:unit': 'CI=1 bun test unit --bail',
        'test:ci': 'bun run test --bail',
        test: 'bun test',
        unit: 'mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      { chain: [['bun', 'test']], misread: null, passed: null, name: 'test' },
      {
        chain: [['CI=1', 'bun', 'test', 'unit', '--bail']],
        name: 'test:unit',
        misread: null,
        passed: null,
      },
      {
        chain: [['bun', 'test']],
        name: 'test:ci',
        passed: 'test',
        misread: null,
      },
    ])
  })

  it.each([
    ["bun run --parallel 'test:*' > log.txt", ['unit', 'unit:deep']],
    ['bun --sequential run lint test:unit', ['lint', 'unit']],
    ['bun run --parallel lint', ['lint']],
    ['bun run --parallel --shell system lint', ['lint']],
  ])(
    'reads every word of %s as the name of a script or a pattern of names',
    async (test, tools) => {
      await createProject({
        scripts: {
          'test:unit:deep': 'unit:deep',
          'test:unit': 'unit',
          lint: 'lint',
          test,
        },
      })
      let [chain] = await readTestChains(root)

      expect(chain).toMatchObject({ misread: null, passed: null })
      expect(new Set(chain!.chain.flat())).toStrictEqual(new Set(tools))
    },
  )

  it('reads a word of such a Bun that names no script as a command line of its own', async () => {
    await createProject({
      scripts: {
        test: `A=1 bun run --parallel unit ./smoke.js "bun test 'a b' && bun run lint" ./scripts/*.ts`,
        lint: 'oxlint',
        unit: 'mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['export', 'A=1'],
          ['mocha'],
          ['export', 'A=1'],
          ['./smoke.js'],
          ['export', 'A=1'],
          ['bun', 'test', 'a b'],
          ['oxlint'],
          ['export', 'A=1'],
          ['./scripts/*.ts'],
        ],
        misread: null,
        passed: null,
        name: 'test',
      },
    ])
  })

  it('goes back to the root after a script that changes the folder', async () => {
    await createProject({
      scripts: {
        test: 'npm run build && npm run lint && mocha',
        build: 'cd packages/ui && vite build',
        lint: 'oxlint',
      },
    })

    await expect(readTestChains(root)).resolves.toMatchObject([
      {
        chain: [
          ['cd', 'packages/ui'],
          ['vite', 'build'],
          ['cd', root],
          ['oxlint'],
          ['mocha'],
        ],
      },
    ])
  })

  it('tells of a line of such a Bun that runs scripts of other packages', async () => {
    await createProject({
      scripts: { test: "bun run --sequential 'pnpm -r test' mocha" },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        misread: 'pnpm -r test',
        chain: [['mocha']],
        passed: null,
        name: 'test',
      },
    ])
  })

  it('follows no word of a Bun that runs scripts of other packages', async () => {
    await createProject({
      scripts: { test: 'bun run --parallel --filter a lint', lint: 'lint' },
    })

    await expect(readTestChains(root)).resolves.toMatchObject([
      { chain: [['bun', 'run', '--parallel', '--filter', 'a', 'lint']] },
    ])
  })

  it('keeps a command of Bun that has the name of the script around it', async () => {
    await createProject({
      scripts: { test: 'bun audit && bun test', audit: 'bun audit' },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [
          ['bun', 'audit'],
          ['bun', 'test'],
        ],
        misread: null,
        passed: null,
        name: 'test',
      },
    ])
  })

  it.each([
    'bun run --workspaces --if-present test',
    "bun run --filter='*' test",
    'pnpm -r test',
    'npm test --workspaces',
    'cd packages/a && pnpm test',
    'bun run --cwd=packages/a unit',
    'bun run -F=a unit',
    'bun --env-file=.env.ci run unit',
  ])(
    'notes %s, which runs scripts of other packages or with other variables',
    async command => {
      await createProject({
        scripts: { test: `${command} && lint`, unit: 'mocha' },
      })
      let [chain] = await readTestChains(root)

      expect(chain).toMatchObject({
        misread: parseCommand(command).at(-1)!.join(' '),
        passed: null,
      })
      expect(chain!.chain.at(-1)).toStrictEqual(['lint'])
    },
  )

  it('notes such a command of a script that the test script runs, the first of several', async () => {
    await createProject({
      scripts: {
        mid: 'bun run --bun unit && bun --env-file=a unit && pnpm -r mid',
        test: 'pnpm run mid && pnpm -r test',
        unit: 'mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        misread: 'bun --env-file=a unit',
        chain: [['mocha'], ['mocha']],
        passed: null,
        name: 'test',
      },
    ])
  })

  it('notes the first script a command passes arguments to, also through a script it runs', async () => {
    await createProject({
      scripts: {
        test: 'npm run mid && npm run other x',
        mid: 'npm run unit -- --grep x',
        'test:outer': 'npm run mid y',
        other: 'mocha',
        unit: 'mocha',
      },
    })

    await expect(readTestChains(root)).resolves.toStrictEqual([
      {
        chain: [['mocha'], ['mocha']],
        passed: 'unit',
        misread: null,
        name: 'test',
      },
      { chain: [['mocha']], name: 'test:outer', passed: 'mid', misread: null },
    ])
  })

  it('lists nothing without test scripts or a readable package.json', async () => {
    await createProject({ scripts: { build: 'vite build' } })

    await expect(readTestChains(root)).resolves.toStrictEqual([])

    await rm(root, { recursive: true })
    await createProject('{ broken')

    await expect(readTestChains(root)).resolves.toStrictEqual([])
    await expect(
      readTestChains(path.join(root, 'missing')),
    ).resolves.toStrictEqual([])
  })
})

describe('findTestScriptCommand', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('finds the first command that the test script runs, in the place of the script that holds it', async () => {
    await expect(
      findRun({
        test: 'cd a && npm run unit && run last',
        unit: 'export B=1; lint; run first',
        'test:a': 'run other',
      }),
    ).resolves.toStrictEqual({
      before: ['cd a', 'export B=1', 'lint'],
      words: 'run first',
      exported: ['B=1'],
    })
  })

  it('reads the other test scripts when the test script holds none, and no script twice along the way', async () => {
    await expect(
      findRun({
        test: 'npm run loop && npm run missing',
        loop: 'npm test; npm run loop',
        'test:a': 'run a',
        build: 'run b',
      }),
    ).resolves.toMatchObject({ words: 'run a' })
    await expect(findRun({ build: 'run b' })).resolves.toBeNull()
  })

  it('gives a script the variables of the command that runs it, and those of no script that ended', async () => {
    await expect(
      findRun({
        test: 'export A=1; B=2 npm run build && C=3 cross-env D=4 npm run unit',
        build: 'export E=5; compile',
        unit: 'run',
      }),
    ).resolves.toStrictEqual({
      before: ['export A=1', 'B=2 npm run build'],
      exported: ['A=1', 'C=3', 'D=4'],
      words: 'run',
    })
  })

  it.each([
    ['npm run unit -- a.js --flag', 'run --own a.js --flag'],
    ['npm run unit a.js --silent -w b', 'run --own a.js'],
    ['npm run unit --silent', 'run --own'],
    ['npm run unit a.js -- b.js', 'run --own a.js b.js'],
    ['pnpm unit a.js --flag', 'run --own a.js --flag'],
    ['pnpm run unit -- a.js', 'run --own -- a.js'],
    ['yarn unit -- a.js -- b.js', 'run --own a.js -- b.js'],
    ['yarn unit a.js', 'run --own a.js'],
    ['bun run unit -- a.js', 'run --own a.js'],
    ['npm run unit -- a.js > log.txt', 'run --own a.js'],
    ['run-s unit -- a.js', 'run --own'],
  ])('puts the arguments of %s after the script', async (test, words) => {
    await expect(findRun({ unit: 'run --own', test })).resolves.toMatchObject({
      words,
    })
  })

  it('puts the arguments after the last command of a script, also through a script in between', async () => {
    await expect(
      findRun({
        middle: 'npm run unit -- b.js',
        test: 'npm run middle -- a.js',
        unit: 'lint && run',
      }),
    ).resolves.toMatchObject({ words: 'run b.js a.js' })
    await expect(
      findRun({ test: 'npm run unit -- a.js', unit: 'run; report' }),
    ).resolves.toMatchObject({ words: 'run' })
  })

  it('splits the scripts as the given function does', async () => {
    await createProject({ scripts: { test: 'a|b' } })

    await expect(
      findTestScriptCommand(
        root,
        words => words,
        text => [text.split('|')],
      ),
    ).resolves.toStrictEqual(['a', 'b'])
  })
})
