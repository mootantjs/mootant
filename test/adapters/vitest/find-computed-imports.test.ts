import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findComputedImports } from '../../../adapters/vitest/find-computed-imports'
import { readImportSpecifiers } from '../../../core/run/read-import-specifiers'

vi.mock(
  import('../../../core/run/read-import-specifiers'),
  async importOriginal => {
    let actual = await importOriginal()
    return { readImportSpecifiers: vi.fn(actual.readImportSpecifiers) }
  },
)

describe('findComputedImports', () => {
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-computed-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('finds the test files that call import() with a computed specifier, in every project, reading each once', async () => {
    let computed = path.join(directory, 'computed.test.ts')
    let plain = path.join(directory, 'plain.test.ts')
    let typed = path.join(directory, 'types.test-d.ts')
    let missing = path.join(directory, 'missing.test.ts')
    await writeFile(computed, "await import(path.join(root, 'sum.ts'))\n")
    await writeFile(plain, "import { sum } from './sum'\nawait import('./b')\n")
    await writeFile(typed, 'await import(name)\n')
    let specifications = [
      { moduleId: plain, pool: 'forks', project: 'a' },
      { moduleId: computed, pool: 'forks', project: 'a' },
      { pool: 'typescript', moduleId: typed, project: 'a' },
      { moduleId: computed, pool: 'threads', project: 'b' },
      { moduleId: missing, pool: 'forks', project: 'a' },
    ]

    let found = await findComputedImports(specifications as never)

    expect(found).toStrictEqual([specifications[1], specifications[3]])
    expect(
      vi
        .mocked(readImportSpecifiers)
        .mock.calls.map(([file]) => file)
        .toSorted(),
    ).toStrictEqual([computed, missing, plain])
  })
})
