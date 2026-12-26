import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findTestCommand } from '../../../adapters/node-test/find-test-command'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Creates empty files in the project, with their folders.
 *
 * @param files - Paths relative to the root.
 */
async function createFiles(files: string[]): Promise<void> {
  await Promise.all(
    files.map(async file => {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true })
      await writeFile(path.join(root, file), '')
    }),
  )
}

/**
 * Creates a project with the given scripts.
 *
 * @param scripts - Scripts of its `package.json`.
 * @returns Absolute path of the project.
 */
async function createProject(scripts: Record<string, string>): Promise<string> {
  root = await mkdtemp(path.join(tmpdir(), 'mootant-command-'))
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts }))
  return root
}

describe('findTestCommand', () => {
  afterEach(async () => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  })

  it('finds the first command of the test scripts that runs node:test', async () => {
    await createProject({
      'test:coverage':
        "pnpm bnt --coverage 100 --coverage-exclude '**/*.test.ts'",
      'test:synced': 'node test/size-synced.ts',
      test: 'pnpm run /^test:/',
      'test:lint': 'oxlint',
    })

    await expect(findTestCommand(root, undefined, 'sh')).resolves.toStrictEqual(
      {
        env: { NODE_ENV: 'test' },
        diagnostics: [],
        problem: null,
        tool: 'bnt',
        written: [],
        flags: [],
        files: [],
      },
    )
  })

  it.each<[string, string[], string[][]]>([
    [
      'sh',
      ['setup/b.js', 'test/a.js', 'test/b.js', 'test/*.js'],
      [['--test'], ['--require', 'setup/a.js']],
    ],
    [
      'yarn',
      ['setup/b.js', 'test/a.js', 'test/b.js', 'test/*.js'],
      [['--test'], ['--require', 'setup/a.js']],
    ],
    [
      'cmd.exe',
      ['test/*.js', 'test/*.js'],
      [['--test'], ['--require', 'setup/*.js']],
    ],
  ])(
    'gives node:test the words that the shell %s makes of the globs, whether a flag takes them or not, in the scripts and in the given command',
    async (shell, files, flags) => {
      let command = 'node --test --require setup/*.js test/*.js "test/*.js"'
      await createProject({ test: command })
      await createFiles(['setup/b.js', 'setup/a.js', 'test/b.js', 'test/a.js'])

      await expect(
        findTestCommand(root, undefined, shell),
      ).resolves.toMatchObject({ problem: null, files, flags })
      await expect(
        findTestCommand(root, command, shell),
      ).resolves.toMatchObject({ problem: null, files, flags })
    },
  )

  it('reads the quotes and backslashes of a script and of the given command as the shell of the scripts does', async () => {
    let command = String.raw`node --test 'test/*.js' test\a.js`
    await createProject({ test: command })
    let sources = [undefined, command]

    await expect(
      Promise.all(
        sources.map(async source => {
          let { files } = await findTestCommand(root, source, 'cmd.exe')
          return files
        }),
      ),
    ).resolves.toStrictEqual(
      sources.map(() => ["'test/*.js'", String.raw`test\a.js`]),
    )
    await expect(
      Promise.all(
        sources.map(async source => {
          let { files } = await findTestCommand(root, source, 'sh')
          return files
        }),
      ),
    ).resolves.toStrictEqual(sources.map(() => ['test/*.js', 'testa.js']))
  })

  it('gives what can give it files as the script has it too: its files and the globs that its flags take', async () => {
    await createProject({
      test: `node --test --import ./setup/[ab].js --test-name-pattern 'a*' ./test/[ab].js "{c,d}.js" > log`,
    })
    await createFiles(['test/a.js', 'setup/a.js'])

    await expect(findTestCommand(root, undefined, 'sh')).resolves.toMatchObject(
      {
        written: ['./test/[ab].js', '{c,d}.js', './setup/[ab].js'],
        files: ['./test/a.js', '{c,d}.js'],
      },
    )
  })

  it('reads the globs of the command in place of a script that another one runs, with its arguments', async () => {
    await createProject({
      test: 'npm run unit -- test/[ab].js "test/*.js"',
      unit: 'node --test',
    })
    await createFiles(['test/b.js', 'test/a.js'])

    await expect(findTestCommand(root, undefined, 'sh')).resolves.toMatchObject(
      { files: ['test/a.js', 'test/b.js', 'test/*.js'], problem: null },
    )
  })

  it.each([undefined, 'node --require setup/*.js --test'])(
    'stops when the paths that the shell makes of a glob end the flags of Node before --test, with the command %s',
    async command => {
      await createProject({ test: 'node --require setup/*.js --test' })
      await createFiles(['setup/a.js'])

      await expect(findTestCommand(root, command, 'sh')).resolves.toMatchObject(
        { flags: [['--require', 'setup/a.js'], ['--test']] },
      )

      await createFiles(['setup/b.js'])

      await expect(findTestCommand(root, command, 'sh')).rejects.toThrow(
        "Once sh has expanded its globs, the test command does not run node:test: node --require setup/a.js setup/b.js --test; quote the globs or set the node-test adapter's command option.",
      )
    },
  )

  it.each<[string, string, string]>([
    ['cd test && node --test', 'sh', 'The test command runs after "cd test"'],
    ['set -f; node --test *.js', 'sh', 'The test command runs after "set -f"'],
    ["node --test $(find . -name '*.js')", 'sh', 'from the output of another'],
    [
      'node --test test/*.js',
      './tools/sh',
      'does not know how ./tools/sh reads',
    ],
  ])(
    'tells why the test files of %s cannot be known under %s',
    async (test, shell, problem) => {
      await createProject({ test })

      await expect(
        findTestCommand(root, undefined, shell),
      ).resolves.toMatchObject({
        problem: expect.stringContaining(problem) as string,
        flags: [['--test']],
      })
    },
  )

  it('falls back to plain node --test, without a warning when there is no test script', async () => {
    await createProject({ build: 'oxlint && node build.js' })

    await expect(findTestCommand(root, undefined, 'sh')).resolves.toStrictEqual(
      {
        flags: [['--test']],
        diagnostics: [],
        problem: null,
        tool: 'node',
        written: [],
        files: [],
        env: {},
      },
    )
  })

  it.each<[string, Record<string, string>]>([
    ['node $FLAGS --test', {}],
    ['c8 npm run unit', { unit: 'node --test test/unit/' }],
    ['node test/run.js', {}],
    ['oxlint && node build.js', {}],
  ])(
    'warns when it runs plain node --test in place of the test script %s',
    async (test, scripts) => {
      await createProject({ ...scripts, test })

      await expect(
        findTestCommand(root, undefined, 'sh'),
      ).resolves.toStrictEqual({
        diagnostics: [
          {
            message:
              "mootant cannot read how the test scripts run node:test, so it runs plain node --test; set the node-test adapter's command option to the node:test command.",
            code: 'config-overridden',
            severity: 'warning',
            column: null,
            line: null,
            file: null,
          },
        ],
        flags: [['--test']],
        problem: null,
        tool: 'node',
        written: [],
        files: [],
        env: {},
      })
    },
  )

  it('leaves out redirects and reads the words after them as words of the same command', async () => {
    await createProject({ test: 'node --test 2>&1 a.js > log.txt b.js' })

    await expect(findTestCommand(root, undefined, 'sh')).resolves.toStrictEqual(
      {
        written: ['a.js', 'b.js'],
        files: ['a.js', 'b.js'],
        flags: [['--test']],
        diagnostics: [],
        problem: null,
        tool: 'node',
        env: {},
      },
    )
  })

  it.each<[string, Record<string, string>]>([
    ['export A=1 && node --test', { A: '1' }],
    ['A=$B node --test', { A: 'x' }],
    ['export MODE=lax; MODE=strict; node --test', { MODE: 'strict' }],
  ])(
    'gives node:test the variables of %s as the shell hands them on',
    async (test, environment) => {
      vi.stubEnv('MODE', undefined)
      vi.stubEnv('B', 'x')
      await createProject({ test })

      await expect(
        findTestCommand(root, undefined, 'sh'),
      ).resolves.toStrictEqual({
        flags: [['--test']],
        env: environment,
        diagnostics: [],
        problem: null,
        tool: 'node',
        written: [],
        files: [],
      })
    },
  )

  it('warns about a variable whose value it cannot expand', async () => {
    await createProject({ test: 'A=$(pwd) node --test' })

    await expect(findTestCommand(root, undefined, 'sh')).resolves.toStrictEqual(
      {
        diagnostics: [
          {
            message:
              'mootant cannot expand the value of A in the test command, so it keeps it as written; give A in the env option of the adapter.',
            code: 'config-overridden',
            severity: 'warning',
            column: null,
            line: null,
            file: null,
          },
        ],
        env: { A: '$(pwd)' },
        flags: [['--test']],
        problem: null,
        tool: 'node',
        written: [],
        files: [],
      },
    )
  })

  it('reads a $ and the glob characters that quotes keep as written', async () => {
    await createProject({
      test: "node --test --test-name-pattern='$NAME' 'test/*.test.js'",
    })

    await expect(findTestCommand(root, undefined, 'sh')).resolves.toStrictEqual(
      {
        flags: [['--test'], ['--test-name-pattern=$NAME']],
        written: ['test/*.test.js'],
        files: ['test/*.test.js'],
        diagnostics: [],
        problem: null,
        tool: 'node',
        env: {},
      },
    )
  })

  it('reads the given command instead of the scripts', async () => {
    await createProject({ test: 'bnt' })

    await expect(
      findTestCommand(root, 'echo start && node --test a.js', 'sh'),
    ).resolves.toMatchObject({ files: ['a.js'], tool: 'node' })
    await expect(findTestCommand(root, 'vitest run', 'sh')).rejects.toThrow(
      'The command "vitest run" does not run node:test; give one such as "node --test", "tsx --test", "bnt" or "borp".',
    )
  })
})
