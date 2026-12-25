import { describe, expect, it } from 'vitest'

import { hasCompileTimeReads } from '../../../adapters/bun/has-compile-time-reads'

describe('hasCompileTimeReads', () => {
  it.each([
    "import { value } from './m.ts' with { type: 'macro' }",
    'import { value } from "./m.ts" with { "type": "macro" }',
    "import * as m from './m.ts' with { type /* a */ : 'macro' }",
    "import { value } from 'macro:./m.ts'",
    "import.meta.glob('./*.ts')",
    "import.meta /* a */ .glob('./*.ts')",
    "import.meta // a\n  .glob('./*.ts')",
    "import.meta./* a */glob('./*.ts')",
    "import.meta. // a\n  glob('./*.ts')",
    "import.meta?.glob('./*.ts')",
    "(import.meta as any).glob('./*.ts')",
    "(import.meta as any /* ) */).glob('./*.ts')",
    "import.meta!\n  .glob('./*.ts')",
    "(import.meta as unknown as {\n  glob: (pattern: string) => object;\n  all: true;\n}).glob('./*.ts')",
    "(import.meta as { glob: (...names: string[]) => A.B })!.glob('./*.ts')",
    "import.meta.glob<{ a: 1 }>('./*.ts')",
  ])('finds that Bun reads files as it compiles %s', text => {
    expect(hasCompileTimeReads('/p/a.ts', text)).toBe(true)
  })

  it.each([
    "join(import.meta.dir, 'glob'); fs.glob('*')",
    "'import.meta.glob(\\'./*\\')'; import.meta.dir",
    "// import.meta.glob('./*.ts')\nimport.meta.dir",
    "import.meta['glob']('./*.ts')",
    "other.meta.glob('./*.ts')",
    "import { value } from './macro' with { type: 'json' }",
    "import { macro } from 'macros'; use('macro')",
    "export { value } from './m.ts'; use('macro')",
    "let text = 'macro: a'",
    "import.meta.global('./*.ts')",
  ])('finds nothing in %s', text => {
    expect(hasCompileTimeReads('/p/a.ts', text)).toBe(false)
  })

  it.each([
    ["import.meta.glob('../../data/*.json')", true],
    ["import.meta.glob('/src/pages/*.tsx')", true],
    ["import.meta.glob('./*.js')", true],
    ["import { a } from './a.js' with { type: 'macro' }", false],
    ["'import.meta.glob'; await glob(files, { ignore: ['**/a'] })", false],
    ["import.meta.dir; other.glob('/src/*')", false],
  ])(
    'counts in an installed package a list of folders, but no macro: %s',
    (text, reads) => {
      expect(hasCompileTimeReads('/p/node_modules/pkg/index.js', text)).toBe(
        reads,
      )
    },
  )

  it.each([
    ['/p/a.vue', "<script>import.meta.glob('./*.ts')</script>"],
    ['/p/run', "import { value } from './m.ts' with { type: 'macro' }"],
    ['/p/a.ts', "import.meta.glob('./*.ts') let"],
  ])('takes %s, which cannot be parsed, by its words alone', (file, text) => {
    expect(hasCompileTimeReads(file, text)).toBe(true)
    expect(hasCompileTimeReads(file, 'let let')).toBe(false)
  })
})
