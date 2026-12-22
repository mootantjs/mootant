import { describe, expect, it } from 'vitest'

import type { ImportedName } from '../../../types/syntax/imported-name'

import { createTestFile } from '../../helpers/create-test-file'
import { readImport } from '../../../core/syntax/read-import'

/**
 * Import that the shared names give `wait`.
 */
const SHARED_WAIT: ImportedName = {
  source: 'node:timers',
  name: 'setTimeout',
  kind: 'named',
}

describe('readImport', () => {
  it.each([
    [
      "import { setTimeout as wait } from 'node:timers'\nwait()",
      { source: 'node:timers', name: 'setTimeout', kind: 'named' },
    ],
    [
      "import { setTimeout as wait } from 'timers/promises'\nwait()",
      { source: 'timers/promises', name: 'setTimeout', kind: 'named' },
    ],
    [
      "import { 'setTimeout' as wait } from 'timers'\nwait()",
      { name: 'setTimeout', source: 'timers', kind: 'named' },
    ],
    [
      "import { '*' as wait } from 'timers'\nwait()",
      { source: 'timers', kind: 'named', name: '*' },
    ],
    [
      "import * as wait from 'node:timers/promises'\nwait()",
      { source: 'node:timers/promises', kind: 'namespace', name: null },
    ],
    [
      "import wait from 'node:timers/promises'\nwait()",
      { source: 'node:timers/promises', name: 'default', kind: 'named' },
    ],
    [
      "import { default as wait } from 'node:timers/promises'\nwait()",
      { source: 'node:timers/promises', name: 'default', kind: 'named' },
    ],
    [
      "import defer * as wait from 'node:timers/promises'\nwait()",
      { source: 'node:timers/promises', kind: 'namespace', name: null },
    ],
    [
      "import { w as wait } from 'a'\nnamespace N { let x = 1 }\neval('')\nwait()",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\nnamespace N { wait() }",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\nnamespace N.M { function f() { wait() } }",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\nenum E { A = wait() }",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\ntype F = (other: number) => typeof wait",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\ntype F = <T extends typeof wait>(wait: number) => T",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\nnamespace N { export let x = true }\nnamespace N { wait() }",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\nnamespace N { wait() }\ndeclare namespace N { function wait(): void; export {} }",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\nnamespace N { wait() }\ndeclare namespace N { type T = string; export type { T as wait } }",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\nnamespace N { wait() }\nnamespace N { function wait() {} }",
      { kind: 'named', source: 'a', name: 'w' },
    ],
    [
      "import { w as wait } from 'a'\nnamespace N { wait() }\nnamespace N.M { export function wait() {} }",
      { kind: 'named', source: 'a', name: 'w' },
    ],
  ])('reads the import of %s', (source, expected) => {
    let { scopes, find } = createTestFile(source)

    expect(readImport(scopes, find('Identifier', 'wait', 1))).toStrictEqual(
      expected,
    )
  })

  it('reads a name used before its import', () => {
    let { scopes, find } = createTestFile(
      "setTimeout()\nimport { setTimeout } from 'node:timers'",
    )

    expect(readImport(scopes, find('Identifier', 'setTimeout'))).toStrictEqual({
      source: 'node:timers',
      name: 'setTimeout',
      kind: 'named',
    })
  })

  it('reads the import of the identifier that declares the name', () => {
    let { scopes, find } = createTestFile(
      "import { setTimeout as wait } from 'node:timers'",
    )

    expect(readImport(scopes, find('Identifier', 'wait'))).toStrictEqual({
      source: 'node:timers',
      name: 'setTimeout',
      kind: 'named',
    })
  })

  it.each([
    'wait()',
    'let wait = f\nwait()',
    "import type { wait } from 'a'\nwait()",
    "import { type wait } from 'a'\nwait()",
    "import { wait } from 'a'\nfunction f(wait) { wait() }",
    'namespace N { export let x = 1 }\nimport wait = N.x\nwait()',
    'namespace N { export let x = 1 }\nexport import wait = N.x\nwait()',
    'namespace M { import wait = N.x; wait() }',
    "import wait = require('a')\nwait()",
    "import source wait from 'a'\nwait()",
    "import { wait } from 'a'\nnamespace S { export function wait() {} }\nnamespace S { wait() }",
    "import { wait } from 'a'\nnamespace S { export declare namespace wait {} }\nnamespace S { wait() }",
    "import { wait } from 'a'\nnamespace N { namespace wait.tools { export let x = 1 } wait() }",
    "import { wait } from 'a'\nnamespace N { declare namespace wait { let x: number } wait() }",
    "import { wait } from 'a'\nnamespace N.wait { wait() }",
    "import { wait } from 'a'\ndeclare namespace N { const a: number; export { a as wait } }\nnamespace N { wait() }",
    'namespace Q { export let y = 1 }\nfunction f() { import wait = Q.y; wait() }',
    'namespace Q { export let y = 1 }\nswitch (n) { case 1: import wait = Q.y; wait() }',
    "import { wait } from 'a'\nenum E { wait = 1, B = wait() }",
    "import { wait } from 'a'\nenum E { wait = 1 }\nenum E { B = wait() }",
  ])('reads no import of %s', source => {
    let { scopes, find } = createTestFile(source)

    expect(readImport(scopes, find('CallExpression').callee)).toBeNull()
  })

  it('looks a name that the program does not declare up among the shared names', () => {
    let { scopes, find } = createTestFile('wait(); o.wait; let own = 1; own()')
    let shared = new Map<string, ImportedName>([
      ['own', { kind: 'named', source: 'm', name: 'own' }],
      ['wait', SHARED_WAIT],
    ])

    expect(readImport(scopes, find('Identifier', 'wait'), shared)).toBe(
      SHARED_WAIT,
    )
    expect(readImport(scopes, find('Identifier', 'wait', 1), shared)).toBeNull()
    expect(readImport(scopes, find('Identifier', 'own', 1), shared)).toBeNull()
    expect(readImport(scopes, find('Identifier', 'wait'))).toBeNull()
  })

  it('reads no import of a shared name that is declared otherwise', () => {
    let { scopes, find } = createTestFile('wait()')

    expect(
      readImport(scopes, find('Identifier', 'wait'), new Map([['wait', null]])),
    ).toBeNull()
  })

  it.each([
    "import { wait } from 'a'\ntype F = (wait: number) => typeof wait",
    "import { wait } from 'a'\ndeclare global { let x: typeof wait }",
    "import { wait } from 'a'\ndeclare module 'm' { let x: typeof wait }",
  ])('reads no import of the type query in %s', source => {
    let { scopes, find } = createTestFile(source)

    expect(readImport(scopes, find('TSTypeQuery').exprName)).toBeNull()
  })

  it('looks a shared name up unless a namespace or enum may give a member of that name', () => {
    let { scopes, find } = createTestFile(
      [
        'namespace N {}',
        'eval(code)',
        'wait()',
        'namespace M { wait() }',
        'namespace M { export function wait() {} }',
        'enum E { wait = 1, A = wait() }',
        'namespace S { wait() }',
        'enum F { A = wait() }',
        'namespace K { export let x = 1 }',
        'namespace K { wait() }',
      ].join('\n'),
    )
    let shared = new Map([['wait', SHARED_WAIT]])
    let imports = [0, 1, 4, 5, 6, 7].map(index =>
      readImport(scopes, find('Identifier', 'wait', index), shared),
    )

    expect(imports).toStrictEqual([
      SHARED_WAIT,
      null,
      null,
      SHARED_WAIT,
      SHARED_WAIT,
      SHARED_WAIT,
    ])
  })

  it.each([
    ['{ Suspense }', 'Suspense', 'Suspense'],
    ['{ Suspense as Wait }', 'Wait', 'Suspense'],
    ['React', 'React.Suspense', 'default'],
    ['* as React', 'React.Suspense', null],
    ['* as ui', 'ui.layout.Panel', null],
  ] as const)('reads the JSX import of %s', (specifier, tag, name) => {
    let [root] = tag.split('.', 1)
    let { sourceCode, find } = createTestFile(
      `import ${specifier} from 'react'\nlet view = <${tag}></${tag}>`,
      'example.tsx',
    )
    for (let index of [0, 1]) {
      expect(
        sourceCode.getImport(find('JSXIdentifier', root, index)),
      ).toStrictEqual({
        kind: name === null ? 'namespace' : 'named',
        source: 'react',
        name,
      })
    }
  })

  it('resolves a shadowed JSX name to the parameter instead of the import', () => {
    let { sourceCode, find } = createTestFile(
      "import { Suspense } from 'react'; function App(Suspense) { return <Suspense /> }",
      'example.jsx',
    )
    let name = find('JSXIdentifier', 'Suspense')
    expect(sourceCode.getImport(name)).toBeNull()
    expect(sourceCode.getBinding(name)?.kind).toBe('parameter')
  })

  it('does not resolve a type-only import from a JSX tag', () => {
    let { sourceCode, find } = createTestFile(
      "import type Wait from 'a'; let x = <Wait />",
      'example.tsx',
    )

    expect(sourceCode.getImport(find('JSXIdentifier', 'Wait'))).toBeNull()
  })
})
