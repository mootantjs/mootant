import { describe, expect, it } from 'vitest'

import { readImportSpecifier } from '../../../core/syntax/read-import-specifier'
import { createTestFile } from '../../helpers/create-test-file'

describe('readImportSpecifier', () => {
  it.each([
    ["import { a } from 'm'", { kind: 'named', source: 'm', name: 'a' }],
    ["import { a as b } from 'm'", { kind: 'named', source: 'm', name: 'a' }],
    [
      "import { 'a-b' as b } from 'm'",
      { kind: 'named', name: 'a-b', source: 'm' },
    ],
    ["import b from 'm'", { name: 'default', kind: 'named', source: 'm' }],
    [
      "import { default as b } from 'm'",
      { name: 'default', kind: 'named', source: 'm' },
    ],
    ["import * as b from 'm'", { kind: 'namespace', source: 'm', name: null }],
    [
      "import defer * as b from 'm'",
      { kind: 'namespace', source: 'm', name: null },
    ],
    ["import type { a } from 'm'", { kind: 'named', source: 'm', name: 'a' }],
    ["import { type a } from 'm'", { kind: 'named', source: 'm', name: 'a' }],
    ["import source b from 'm'", null],
  ])('reads the name that %s declares', (source, expected) => {
    let declaration = createTestFile(source).find('ImportDeclaration')

    expect(
      readImportSpecifier(declaration, declaration.specifiers[0]!),
    ).toStrictEqual(expected)
  })
})
