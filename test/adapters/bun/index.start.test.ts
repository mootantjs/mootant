// spell-checker:ignore FEFF
import { writeFile, readFile, symlink, chmod, mkdir } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { BunAdapterOptions } from '../../../adapters/bun/index'

import { compareCodeUnits } from '../../../core/compare-code-units'
import { listOptionKeys } from '../../helpers/list-option-keys'
import { createBunScope } from '../../helpers/create-bun-scope'
import { getBunBinary } from '../../helpers/get-bun-binary'
import { bunAdapter } from '../../../adapters/bun/index'
import { version } from '../../../package.json'

/**
 * Character that can start a file to tell its encoding.
 */
const BYTE_ORDER_MARK = '\u{FEFF}'

/**
 * Projects and sessions of the current test, which `cleanUp` removes.
 */
let { clearVariables, createProject, cleanUp, start } = createBunScope()

/**
 * Starts a session on a project and lists its files. Bun orders them as the
 * file system does, so the test does not depend on it.
 *
 * @param root - Root of the project.
 * @param options - Options of the adapter.
 * @returns The files from the root, sorted.
 */
async function list(
  root: string,
  options?: BunAdapterOptions,
): Promise<string[]> {
  let { session } = await start(root, options)
  let files = await session.listTestFiles()
  return files.map(file => path.relative(root, file)).toSorted(compareCodeUnits)
}

/**
 * Makes a module that leaves a file behind when it runs.
 *
 * @param name - Name of the file, without `.ran`.
 * @returns Text of the module.
 */
function leave(name: string): string {
  return `import { writeFileSync } from 'node:fs'\nwriteFileSync('${name}.ran', '')\n`
}

describe('bunAdapter', { timeout: 60_000 }, () => {
  beforeEach(clearVariables)

  afterEach(cleanUp)

  it('is named bun, runs units side by side and has the version of mootant', () => {
    expect(bunAdapter()).toMatchObject({
      parallelUnits: true,
      batch: false,
      name: 'bun',
      version,
    })
  })

  it('gives a saved dry run another key with any other option', () => {
    let keys = listOptionKeys<BunAdapterOptions>(
      bunAdapter,
      { command: 'bun test', env: { MODE: 'a' } },
      { command: 'bun test --only', env: { MODE: 'b' } },
    )

    expect([...new Set(keys)]).toHaveLength(4)
  })

  it("starts the project's Bun and lists the test files as Bun finds them, and the preloads, without running anything of the project", async () => {
    let root = await createProject(
      {
        'node_modules/pkg/index.js': leave('pkg'),
        'tests/helper.ts': leave('e'),
        'src/a:b.test.ts': leave('f'),
        'src/b_test.tsx': leave('b'),
        'src/a.test.ts': leave('a'),
        'src/c.spec.js': leave('c'),
        'src/tested.ts': leave('d'),
        'setup.ts': leave('setup'),
        'more.ts': leave('more'),
      },
      { scripts: { test: 'bun test --preload ./more.ts' } },
    )
    await writeFile(
      path.join(root, 'bunfig.toml'),
      '[test]\npreload = ["./setup.ts", "pkg"]\n',
    )
    let { session } = await start(root)

    expect(session).toMatchObject({
      version: execFileSync(getBunBinary(), ['--version'], {
        encoding: 'utf8',
      }).trim(),
      diagnostics: [],
      workers: 2,
    })
    await expect(list(root)).resolves.toStrictEqual([
      'more.ts',
      'setup.ts',
      'src/a.test.ts',
      'src/a:b.test.ts',
      'src/b_test.tsx',
      'src/c.spec.js',
    ])
    expect(
      ['a', 'b', 'c', 'd', 'e', 'f', 'pkg', 'setup', 'more'].filter(name =>
        existsSync(path.join(root, `${name}.ran`)),
      ),
    ).toStrictEqual([])
  })

  it.each([
    ['bun test b', ['lib/b.test.ts', 'src/b.test.ts']],
    ['bun test ./src/a.test.ts lib', ['lib/b.test.ts', 'src/a.test.ts']],
    ['bun test src/{a,b}.*.ts', ['src/a.test.ts', 'src/b.test.ts']],
    ["bun test --path-ignore-patterns 'src/**'", ['lib/b.test.ts']],
    ['bun test --files-from=list.txt', ['src/a.test.ts']],
    ['BUN_OPTIONS="--files-from=list.txt" bun test', ['src/a.test.ts']],
    ['bun test --config=src.toml', ['src/a.test.ts', 'src/b.test.ts']],
    ['bun test --config=ignore.json', ['src/a.test.ts', 'src/b.test.ts']],
    ['bun test -- lib', ['lib/b.test.ts']],
  ])('lists the test files that %s chooses', async (test, files) => {
    let root = await createProject(
      {
        'ignore.json':
          '{ "test": { "pathIgnorePatterns": ["lib/**"], } } // comment',
        'src.toml': '[test]\nroot = "src"\n',
        'list.txt': 'src/a.test.ts\n',
        'src/a.test.ts': '',
        'src/b.test.ts': '',
        'lib/b.test.ts': '',
      },
      { scripts: { test } },
    )

    await expect(list(root)).resolves.toStrictEqual(files)
  })

  it.each([
    ['an alias of tsconfig.json', 'bun test --preload=#t/setup', 't/setup.ts'],
    [
      'an alias of another tsconfig',
      'bun test --tsconfig-override=other.json --preload=#t/setup',
      'o/setup.ts',
    ],
    [
      'a condition of the command',
      'bun --conditions=own-setup test --preload=#chosen',
      't/setup.ts',
    ],
    ['no condition', 'bun test --preload=#chosen', 'o/setup.ts'],
    [
      'the main field of the command',
      'bun test --main-fields=module --preload=./t',
      't/module.ts',
    ],
    [
      'the inspector of Bun',
      'BUN_INSPECT_PRELOAD=./o/setup.ts bun test',
      'o/setup.ts',
    ],
  ])('finds a preload by %s', async (_way, command, setup) => {
    let root = await createProject(
      {
        'tsconfig.json':
          '{ "compilerOptions": { "paths": { "#t/*": ["./t/*"] } } }',
        'other.json':
          '{ "compilerOptions": { "paths": { "#t/*": ["./o/*"] } } }',
        't/package.json': '{ "main": "./setup.ts", "module": "./module.ts" }',
        't/module.ts': '',
        't/setup.ts': '',
        'o/setup.ts': '',
        'a.test.ts': '',
      },
      {
        imports: {
          '#chosen': { 'own-setup': './t/setup.ts', default: './o/setup.ts' },
        },
      },
    )

    await expect(list(root, { command })).resolves.toStrictEqual([
      'a.test.ts',
      setup,
    ])
  })

  it('runs the binary behind the shim of a version manager, which takes the version of the root', async () => {
    let root = await createProject({
      'node_modules/.bin/bun': `#!/bin/sh\ncat .bun-version >> starts || exit 1\nexec "${getBunBinary()}" "$@"\n`,
      '.bun-version': '1.5.0',
      'a.test.ts': '',
    })
    await chmod(path.join(root, 'node_modules', '.bin', 'bun'), 0o755)
    vi.stubEnv('PATH', '/usr/bin:/bin')

    await expect(list(root)).resolves.toStrictEqual(['a.test.ts'])
    await expect(readFile(path.join(root, 'starts'), 'utf8')).resolves.toBe(
      '1.5.0',
    )
  })

  it('runs the binary that the test script names by its path, not another one of the project', async () => {
    let root = await createProject(
      {
        'tools/bun': `#!/bin/sh\ntouch starts\nexec "${getBunBinary()}" "$@"\n`,
        'node_modules/.bin/bun': '#!/bin/sh\nexit 1\n',
        'a.test.ts': '',
      },
      { scripts: { test: './tools/bun test' } },
    )
    await Promise.all(
      ['tools/bun', 'node_modules/.bin/bun'].map(file =>
        chmod(path.join(root, file), 0o755),
      ),
    )

    await expect(list(root)).resolves.toStrictEqual(['a.test.ts'])
    expect(existsSync(path.join(root, 'starts'))).toBe(true)
  })

  it('tells of an older Bun', async () => {
    let answer = '{"kind":"runtime","version":"1.4.5"}'
    let root = await createProject({
      'node_modules/.bin/bun': `#!/bin/sh\nfor last; do :; done\nout="$(echo "$last" | sed 's/.*"out":"\\([^"]*\\)".*/\\1/')"\necho '${answer}' >> "$out"\n`,
      'a.test.ts': '',
    })
    let binary = path.join(root, 'node_modules', '.bin', 'bun')
    await chmod(binary, 0o755)

    await expect(start(root)).rejects.toThrow(
      new Error(
        `mootant runs Bun 1.5 or later, but ${binary} is Bun 1.4.5; update the bun package if that file lies in node_modules, else Bun itself.`,
      ),
    )
  })

  it.each(['ucs2', 'utf8'] as const)(
    'reads a config in %s that starts with a byte order mark',
    async encoding => {
      let root = await createProject({ 'a.test.ts': '', 'setup.ts': '' })
      await writeFile(
        path.join(root, 'bunfig.toml'),
        `${BYTE_ORDER_MARK}[test]\npreload = ["./setup.ts"]\n`,
        encoding,
      )

      await expect(list(root)).resolves.toStrictEqual(['a.test.ts', 'setup.ts'])
    },
  )

  it.each([
    ['a link of npm', (stub: string, link: string) => symlink(stub, link)],
    [
      'a shim of pnpm',
      (stub: string, link: string) =>
        writeFile(link, `#!/bin/sh\nexec "${stub}" "$@"\n`, { mode: 0o755 }),
    ],
  ])(
    'knows the package bun whose install script did not run behind %s',
    async (_, write) => {
      let root = await createProject({ 'a.test.ts': '' })
      let directory = path.join(root, 'node_modules', '.bin')
      let link = path.join(directory, 'bun')
      await mkdir(directory, { recursive: true })
      await write(
        path.join(
          path.dirname(fileURLToPath(import.meta.resolve('bun/package.json'))),
          'bin',
          'bun.exe',
        ),
        link,
      )

      await expect(start(root)).rejects.toThrow(
        new Error(
          `The bun package behind ${link} has no binary, since its install script did not run; run npm rebuild bun, or allow that script and install again.`,
        ),
      )
    },
  )

  it.each([
    [
      '[test\n',
      /^mootant cannot read .*bunfig\.toml: TOML Parse error: .*; run the test command itself to see what Bun says of it\.$/su,
    ],
    [
      '[test]\nroot = "missing"\n',
      /^bun test exited with code 1 before it listed the test files of .*: error: .*missing/u,
    ],
    [
      '[test]\n"smol" = "a"\n',
      /^bun test exited with code 1 before it listed the test files of .*: error: expected boolean/u,
    ],
  ])('says what is wrong with the config %j', async (config, message) => {
    let root = await createProject({ 'bunfig.toml': config, 'a.test.ts': '' })

    await expect(start(root)).rejects.toThrow(message)
  })

  it('says that a config of the command is missing', async () => {
    let root = await createProject({ 'a.test.ts': '' })

    await expect(
      start(root, { command: 'bun test --config=missing.toml' }),
    ).rejects.toThrow(
      `mootant cannot read ${path.join(root, 'missing.toml')}: ENOENT: no such file or directory, open '${path.join(root, 'missing.toml')}'; run the test command itself to see what Bun says of it.`,
    )
  })

  it.each([
    ['bun test', ''],
    ['bun test missing', ' for missing'],
    ['bun test src/*.test.ts', ' for src/*.test.ts'],
  ])('says that %s finds no test files', async (command, words) => {
    let root = await createProject({ 'src/a.ts': '' })

    await expect(start(root, { command })).rejects.toThrow(
      new Error(
        `bun test finds no test files in ${root}${words}; add a test, fix the test script or set the bun adapter's command option.`,
      ),
    )
  })

  it('refuses a project below a folder with a colon', async () => {
    let root = path.join(await createProject({}), 'a:b')
    await mkdir(root)
    await writeFile(path.join(root, 'a.test.ts'), '')

    await expect(start(root)).rejects.toThrow('whose path has a colon')
  })

  it('starts nothing once the run is interrupted', async () => {
    let root = await createProject({ 'a.test.ts': '' })
    let reason = new Error('interrupted')

    await expect(
      start(root, { context: { signal: AbortSignal.abort(reason) } }),
    ).rejects.toThrow(reason)
  })
})
