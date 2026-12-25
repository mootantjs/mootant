import type { ResolveRequest, BunApi } from 'bun'

import { describe, expect, it, vi } from 'vitest'

import { createModuleFinder } from '../../../../adapters/bun/preload/create-module-finder'

describe('createModuleFinder', () => {
  it.each<[ResolveRequest['kind'], boolean]>([
    ['import-statement', true],
    ['dynamic-import', true],
    ['require-call', false],
    ['require-resolve', false],
  ])(
    'finds the file of a name for a request of the kind %s as Bun does',
    (kind, imported) => {
      let resolveSync = vi.fn<BunApi['resolveSync']>(() => '/p/a.ts')
      let finder = createModuleFinder({ resolveSync })

      expect(finder.find('./a', '/p', kind)).toBe('/p/a.ts')
      expect(resolveSync.mock.calls).toStrictEqual([['./a', '/p', imported]])
    },
  )

  it('finds nothing where Bun throws', () => {
    let finder = createModuleFinder({
      resolveSync: () => {
        throw new Error('Cannot find ./a')
      },
    })

    expect(finder.find('./a', '/p', 'require-call')).toBeNull()
    expect(finder.busy).toBe(false)
  })

  it('tells the hooks that Bun asks meanwhile that it looks for a file', () => {
    let seen: boolean[] = []
    let finder = createModuleFinder({
      resolveSync: () => {
        seen.push(finder.busy)
        return '/p/a.ts'
      },
    })
    seen.push(finder.busy)
    finder.find('./a', '/p', 'import-statement')
    seen.push(finder.busy)

    expect(seen).toStrictEqual([false, true, false])
  })
})
