import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { readImportSpecifiers } from '../../../core/run/read-import-specifiers'

describe('readImportSpecifiers', () => {
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-specifiers-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('reads static imports, re-exports and dynamic imports, a computed one as null', async () => {
    let file = path.join(directory, 'a.test.ts')
    await writeFile(
      file,
      [
        "await import('./early')",
        "import { a } from './a.js'",
        "import type { B } from './b'",
        "import { type C, c } from './c'",
        "import 'vitest'",
        "export { d } from './d'",
        "export type { E } from './e'",
        'await import(`./f`)',
        // eslint-disable-next-line no-template-curly-in-string
        'await import(`./${name}.js`)',
        "await import(path.join(directory, 'g.js'))",
        '',
      ].join('\n'),
    )

    await expect(readImportSpecifiers(file)).resolves.toStrictEqual([
      './a.js',
      './c',
      'vitest',
      './d',
      './early',
      './f',
      null,
      null,
    ])
  })

  it('reads nothing from files it cannot read or parse', async () => {
    let component = path.join(directory, 'a.test.vue')
    await writeFile(component, "import a from './a'\n")

    await expect(
      Promise.all([
        readImportSpecifiers(path.join(directory, 'missing.test.ts')),
        readImportSpecifiers(component),
      ]),
    ).resolves.toStrictEqual([[], []])
  })
})
