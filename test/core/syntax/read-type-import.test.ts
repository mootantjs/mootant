import { describe, expect, it } from 'vitest'

import type { ImportedName } from '../../../types/syntax/imported-name'

import { readTypeImport } from '../../../core/syntax/read-type-import'
import { createTestFile } from '../../helpers/create-test-file'
import { walkTree } from '../../../core/tree/walk-tree'

/**
 * Comment before the type names that a test reads.
 */
const MARK = '/**/'

/**
 * Import of the type `Dayjs`.
 */
const DAYJS: ImportedName = { source: 'dayjs', kind: 'named', name: 'Dayjs' }

/**
 * Default import of dayjs, the root of `dayjs.Dayjs`.
 */
const ROOT: ImportedName = { source: 'dayjs', name: 'default', kind: 'named' }

/**
 * Reads the imports of the type names that a `/**\/` comment marks in a
 * snippet.
 *
 * @param source - Text of the snippet.
 * @param shared - Type names that the other programs of the file share.
 * @returns What each marked name imports, in source order.
 */
function readMarkedNames(
  source: string,
  shared?: ReadonlyMap<string, ImportedName | null>,
): (ImportedName | null)[] {
  let { parsed, scopes } = createTestFile(source)
  let imports: (ImportedName | null)[] = []
  walkTree(parsed.program, node => {
    if (node.type === 'Identifier' && source.endsWith(MARK, node.start)) {
      imports.push(readTypeImport(scopes, node, shared))
    }
    return true
  })
  return imports
}

describe('readTypeImport', () => {
  it.each([
    [
      "import { DateTime } from 'dates'\nfunction f(d: /**/DateTime) {}",
      { name: 'DateTime', source: 'dates', kind: 'named' },
    ],
    ["import type { Dayjs } from 'dayjs'\nfunction f(d: /**/Dayjs) {}", DAYJS],
    ["import { type Dayjs } from 'dayjs'\nfunction f(d: /**/Dayjs) {}", DAYJS],
    [
      "import { type Dayjs as Day } from 'dayjs'\nfunction f(d: /**/Day) {}",
      DAYJS,
    ],
    [
      "import type { 'Dayjs' as Day } from 'dayjs'\nfunction f(d: /**/Day) {}",
      DAYJS,
    ],
    ["import type Day from 'dayjs'\nfunction f(d: /**/Day) {}", ROOT],
    ["import dayjs from 'dayjs'\nfunction f(d: /**/dayjs.Dayjs) {}", ROOT],
    ["import type dayjs from 'dayjs'\nfunction f(d: /**/dayjs.Dayjs) {}", ROOT],
    [
      "import * as dayjs from 'dayjs'\nfunction f(d: /**/dayjs.Dayjs) {}",
      { kind: 'namespace', source: 'dayjs', name: null },
    ],
    [
      "import type * as dayjs from 'dayjs'\nfunction f(d: /**/dayjs.a.Dayjs) {}",
      { kind: 'namespace', source: 'dayjs', name: null },
    ],
    [
      "import type { Dayjs } from 'dayjs'\ninterface Day extends /**/Dayjs {}",
      DAYJS,
    ],
    [
      "import dayjs from 'dayjs'\ninterface Day extends /**/dayjs.a.Dayjs {}",
      ROOT,
    ],
    [
      "import type { Dayjs } from 'dayjs'\nclass Day implements /**/Dayjs {}",
      DAYJS,
    ],
    [
      "import dayjs from 'dayjs'\nclass Day implements /**/dayjs.Dayjs {}",
      ROOT,
    ],
    ["let day: /**/Dayjs\nimport type { Dayjs } from 'dayjs'", DAYJS],
  ])('reads the import of the marked name in %s', (source, expected) => {
    expect(readMarkedNames(source)).toStrictEqual([expected])
  })

  it.each([
    'function f(Dayjs: string, d: /**/Dayjs) {}',
    'function f() { const Dayjs = 1; let d: /**/Dayjs }',
    'function f() { function Dayjs() {} let d: /**/Dayjs }',
    'let f = function Dayjs(d: /**/Dayjs) {}',
    'namespace N { namespace Dayjs {} let d: /**/Dayjs }',
    'class Day { Dayjs = 1; m(d: /**/Dayjs) {} }',
    'function f() { type Dayjs = 1 } let d: /**/Dayjs',
    'function f(d: /**/Dayjs) { type Dayjs = 1 }',
    'switch (x as /**/Dayjs) { case 1: type Dayjs = 1 }',
    'function f<Dayjs>() {} function g(d: /**/Dayjs) {}',
    'type A<T> = T extends [infer Dayjs] ? 1 : /**/Dayjs',
    'type A<T> = T extends [infer Dayjs, /**/Dayjs] ? 1 : 2',
    'type A = { [Dayjs in string]: 1 } | /**/Dayjs',
    'type A = [infer Dayjs] | /**/Dayjs',
    'class Day implements this, /**/Dayjs {}',
    'enum E { Dayjs } let d: /**/Dayjs',
    'enum E { Day = 1, A = x as /**/Dayjs }',
    'enum N { a } namespace N { let d: /**/Dayjs }',
    "declare module 'm' { interface Dayjs {} } let d: /**/Dayjs",
    'declare global { interface Dayjs {} } let d: /**/Dayjs',
  ])('looks past what hides no type in %s', source => {
    expect(
      readMarkedNames(`import type { Dayjs } from 'dayjs'\n${source}`),
    ).toStrictEqual([DAYJS])
  })

  it.each([
    'function f() { type Dayjs = 1; let d: /**/Dayjs }',
    'function f() { interface Dayjs {} let d: /**/Dayjs }',
    'function f() { class Dayjs {} let d: /**/Dayjs }',
    'function f() { enum Dayjs { a } let d: /**/Dayjs }',
    'let day = class Dayjs { m(d: /**/Dayjs) {} }',
    'function f<Dayjs>(d: /**/Dayjs) {}',
    'class Day<Dayjs> implements /**/Dayjs {}',
    'interface Day<Dayjs> extends /**/Dayjs {}',
    'interface Day { m<Dayjs>(d: /**/Dayjs): void }',
    'type A = { [Dayjs in string]: /**/Dayjs }',
    'type A<T> = T extends [infer Dayjs] ? /**/Dayjs : 1',
    'type A<T> = T extends (T extends [infer Dayjs] ? /**/Dayjs : 1) ? 2 : 3',
    'type A<T> = T extends (T extends 1 ? [infer Dayjs] : 2) ? /**/Dayjs : 3',
    'type A<T> = T extends [infer Dayjs, infer Dayjs] ? /**/Dayjs : 1',
    'type A<T> = T extends [infer Dayjs] ? [<Dayjs>() => 1, /**/Dayjs] : 1',
    'type A<T> = T extends (<Dayjs>(a: infer Dayjs, b: /**/Dayjs) => 1) ? 1 : 2',
    'function f<Dayjs>() { function g<Dayjs>() {} let d: /**/Dayjs }',
    'type A<T> = T extends [infer Dayjs extends /**/Dayjs] ? 1 : 2',
    'enum E { Dayjs = 1 } enum E { A = x as /**/Dayjs }',
    'namespace N { import Dayjs = Q.Day; let d: /**/Dayjs }',
    'namespace N { let d: /**/Dayjs } namespace N { export type Dayjs = 1 }',
    'namespace N.M { let d: /**/Dayjs } namespace N { export type Dayjs = 1 }',
    "declare module 'dayjs' { interface Day { a: /**/Dayjs } }",
    'declare global { interface Day { a: /**/Dayjs } }',
  ])('reads no import of a type that something else declares in %s', source => {
    expect(
      readMarkedNames(`import type { Dayjs } from 'dayjs'\n${source}`),
    ).toStrictEqual([null])
  })

  it.each([
    'function f(dayjs: string, d: /**/dayjs.Dayjs) {}',
    'function f<dayjs>(d: /**/dayjs.Dayjs) {}',
    'function f() { interface dayjs {} let d: /**/dayjs.Dayjs }',
    'function f() { class dayjs {} let d: /**/dayjs.Dayjs }',
    'let day = class dayjs { m(d: /**/dayjs.Dayjs) {} }',
    'enum E { dayjs = 1, A = x as /**/dayjs.Dayjs }',
    'namespace N { namespace dayjs {} } let d: /**/dayjs.Dayjs',
  ])('looks past what is no namespace in %s', source => {
    expect(
      readMarkedNames(`import dayjs from 'dayjs'\n${source}`),
    ).toStrictEqual([ROOT])
  })

  it.each([
    'namespace N { namespace dayjs {} let d: /**/dayjs.Dayjs }',
    'namespace N { declare namespace dayjs {} let d: /**/dayjs.Dayjs }',
    'namespace N { export namespace dayjs {} let d: /**/dayjs.Dayjs }',
    'namespace N.dayjs { let d: /**/dayjs.Dayjs }',
    'function f() { enum dayjs { Dayjs } let d: /**/dayjs.Dayjs }',
    'namespace N { import dayjs = Q.day; let d: /**/dayjs.Dayjs }',
  ])('reads no import of a namespace that %s declares', source => {
    expect(
      readMarkedNames(`import dayjs from 'dayjs'\n${source}`),
    ).toStrictEqual([null])
  })

  it.each([
    'let d: /**/Dayjs',
    "import source Dayjs from 'dayjs'\nlet d: /**/Dayjs",
    "import Dayjs = require('dayjs')\nlet d: /**/Dayjs",
    "import type Dayjs = require('dayjs')\nlet d: /**/Dayjs",
    "import type { Dayjs as /**/Day } from 'dayjs'",
    "import type { Dayjs } from 'dayjs'\nexport { /**/Dayjs as Day }",
    "import { Dayjs } from 'dayjs'\nf(/**/Dayjs)",
    "import { Dayjs } from 'dayjs'\nclass Day extends /**/Dayjs {}",
    "import dayjs from 'dayjs'\nlet d: typeof /**/dayjs",
    "import dayjs from 'dayjs'\nlet d: N./**/dayjs",
  ])('reads no import of the marked name in %s', source => {
    expect(readMarkedNames(source)).toStrictEqual([null])
  })

  it('reads the import that a module declaration holds in its body only', () => {
    expect(
      readMarkedNames(
        [
          "declare module 'm' {",
          "  import type { Dayjs } from 'dayjs'",
          '  interface Day { a: /**/Dayjs }',
          '}',
          'let d: /**/Dayjs',
        ].join('\n'),
      ),
    ).toStrictEqual([DAYJS, null])
  })

  it('looks a name that the program does not declare up among the shared names', () => {
    let shared = new Map([
      ['Dayjs', DAYJS],
      ['Moment', null],
      ['dayjs', ROOT],
    ])

    expect(
      readMarkedNames(
        [
          'let a: /**/Dayjs, b: /**/dayjs.Dayjs, c: /**/Moment, d: /**/Date',
          'function f<Dayjs>(e: /**/Dayjs) {}',
          'f(/**/Dayjs)',
        ].join('\n'),
        shared,
      ),
    ).toStrictEqual([DAYJS, ROOT, null, null, null, null])
  })
})
