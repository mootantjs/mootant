import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { cp } from 'node:fs/promises'
import path from 'node:path'

import { writeTimeoutConfig } from '../../helpers/write-timeout-config'
import { runBunBothWays } from '../../helpers/run-bun-both-ways'
import { createBunScope } from '../../helpers/create-bun-scope'

/**
 * Projects of the current test, which `cleanUp` removes.
 */
let { clearVariables, createProject, cleanUp } = createBunScope()

/**
 * Lines by which a test file gets `text` of a source file, each in a way of its
 * own, by the name of the source file. No other line leads to that file.
 */
const WAYS = {
  'mocked.ts': `mock.module('../lib/other.ts', () => import('../src/mocked.ts'))
let { text } = await import('../lib/other.ts')`,
  'addressed.ts':
    "let { text } = await import(new URL('../src/addressed.ts', import.meta.url).href)",
  'located.ts':
    "let { text } = await import(Bun.resolveSync('../src/located.ts', import.meta.dir))",
  'created.cjs':
    "let { text } = createRequire(import.meta.url)('../src/created.cjs')",
  'computed.ts':
    "let { text } = await import(['..', 'src', 'computed.ts'].join('/'))",
  'required.ts': "let { text } = import.meta.require('../src/required.ts')",
  'preloaded.ts': "let text = Reflect.get(globalThis, 'text')",
  'queried.ts': "import { text } from '../src/queried.ts?v=1'",
  'common.cjs': "import { text } from '../src/common.cjs'",
  'at:noon.ts': "import { text } from '../src/at:noon.ts'",
  'conditional.ts': "import { text } from '#conditional'",
  'exported.ts': "import { text } from '../lib/index.ts'",
  'inner.cjs': "import { text } from '../lib/outer.cjs'",
  'aliased.ts': "import { text } from '@/aliased'",
  'named.ts': "import { text } from 'ways/named'",
}

describe('bunAdapter', { timeout: 120_000 }, () => {
  beforeEach(clearVariables)

  afterEach(cleanUp)

  it('agrees with mutants applied by hand', async () => {
    let root = await createProject({
      'test/half:way.test.ts': `import { expect, test } from 'bun:test'
import { half } from '../src/half:way.ts'
test('gives a half', () => {
  expect(half(4)).toBe(2)
})
`,
      'src/half:way.ts': `import { double } from './twice.ts'
export function half(value: number): number {
  return (double(value) * 2) / 8
}
`,
      '.env': `STAGE=\${CI:-local}\n`,
    })
    await cp(
      fileURLToPath(new URL('../../fixtures/bun/basic', import.meta.url)),
      root,
      { recursive: true },
    )
    await writeTimeoutConfig(root)

    let { original, result, rows } = await runBunBothWays(root, ['session'])

    expect(original).toBe(true)
    expect(rows.length).toBeGreaterThan(80)
    expect(new Set(rows.map(row => row.reference))).toStrictEqual(
      new Set(['survived', 'Timeout', 'killed']),
    )
    expect(
      rows.flatMap((row, index) =>
        row.verdict === row.reference ?
          []
        : [
            [
              row.mutant,
              row.reference,
              row.verdict,
              result.results[index]!.cause,
            ].join(' | '),
          ],
      ),
    ).toStrictEqual([
      /**
       * The test waits for an answer that never comes until its own time limit
       * fails it.
       */
      'src/reply.ts | comparison-operator | message.length > 1 | killed | Timeout | time-limit',
    ])
    expect(result.diagnostics).toStrictEqual([])
  })

  it('agrees with mutants applied by hand where one way of loading alone leads to them', async () => {
    let names = Object.keys(WAYS)
    let sources = names.map((name): [string, string] => [
      `src/${name}`,
      `${name.endsWith('.cjs') ? 'exports.text' : 'export let text'} = known => (known ? 'yes' : 'no')\n`,
    ])
    let tests = Object.entries(WAYS).map(([name, load]): [string, string] => [
      `test/${path.parse(name).name}.test.js`,
      `import { expect, mock, test } from 'bun:test'
import { createRequire } from 'node:module'
${load}
test('knows', () => {
  expect(text(true)).toBe('yes')
})
`,
    ])
    let root = await createProject(
      {
        ...Object.fromEntries([...sources, ...tests]),
        'setup.ts':
          "import { text } from './src/preloaded.ts'\nReflect.set(globalThis, 'text', text)\n",
        'tsconfig.json':
          '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
        'lib/outer.cjs': "exports.text = require('../src/inner.cjs').text\n",
        'lib/index.ts': "export * from '../src/exported.ts'\n",
        'lib/other.ts': "export let text = () => 'other'\n",
      },
      {
        imports: {
          '#conditional': {
            own: './src/conditional.ts',
            default: './lib/other.ts',
          },
        },
        scripts: { test: 'bun test --conditions=own --preload=./setup.ts' },
        exports: { './named': './src/named.ts' },
        name: 'ways',
      },
    )
    await writeTimeoutConfig(root)

    let { original, result, rows } = await runBunBothWays(root, [])
    let references = new Map(
      names.map(name => [`src/${name}`, new Set<string>()]),
    )
    for (let [index, { reference }] of rows.entries()) {
      references.get(result.results[index]!.mutant.file)!.add(reference)
    }

    expect(original).toBe(true)
    expect(
      rows.filter(({ reference, verdict }) => verdict !== reference),
    ).toStrictEqual([])
    expect(references).toStrictEqual(
      new Map(
        names.map(name => [`src/${name}`, new Set(['survived', 'killed'])]),
      ),
    )
    expect(result.diagnostics).toStrictEqual([])
  })
})
