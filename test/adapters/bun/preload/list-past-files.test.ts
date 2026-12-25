import { describe, expect, it, vi } from 'vitest'
import path from 'node:path'

import { listPastFiles } from '../../../../adapters/bun/preload/list-past-files'

/**
 * Lists the past files of a unit that switches `/p/a.ts`, `/p/b.ts` and
 * `/p/db:seed.ts`.
 *
 * @param cached - Keys of Bun's cache of modules.
 * @param seen - What the hooks know, when they know something.
 * @returns Absolute paths.
 */
function list(
  cached: string[],
  seen: { served?: string[]; asked?: string[] } = {},
): string[] {
  let planned = new Set(['/p/db:seed.ts', '/p/a.ts', '/p/b.ts'])
  return listPastFiles(cached, file => planned.has(file), {
    served: new Set(seen.served),
    asked: new Set(seen.asked),
  })
}

describe('listPastFiles', () => {
  it('lists the files that ran but not with their switched text', () => {
    let asked = ['/p/a.ts', '/p/b.ts', '/p/b.ts?raw', '/p/db:seed.ts']

    expect(
      list(['/p/a.ts', '/p/b.ts', '/p/c.ts'], { served: ['/p/a.ts'], asked }),
    ).toStrictEqual(['/p/b.ts'])
    expect(list(['/p/b.ts?raw'], { asked })).toStrictEqual([])
  })

  it.each([
    ['own:/p/a.ts', '/p/a.ts'],
    ['own:/p/a.ts?fresh=1', '/p/a.ts'],
    ['/p/a.ts?at=10:35.ts', '/p/a.ts'],
    ['/p/a.ts?fresh=0.5', '/p/a.ts'],
    ['/p/a.ts?fresh=1.', '/p/a.ts'],
    ['/p/db:seed.ts', '/p/db:seed.ts'],
  ])(
    'lists the file of the id %s, which Bun asked nothing about',
    (key, file) => {
      expect(list([key, key])).toStrictEqual([file])
    },
  )

  it.each([
    '/p/a.ts',
    '/p/a.ts?fresh=1',
    '/p/a.ts?fresh=0.x',
    '/p/a.ts?fresh=1.é',
    '/p/a.ts?raw&t=0.5',
    '/p/c.ts?fresh=0.5',
    'own:/p/c.ts',
    'node:fs',
  ])('leaves out the id %s', key => {
    expect(list([key])).toStrictEqual([])
  })

  it('does not ask a function of node:path that a test replaced', () => {
    vi.spyOn(path, 'isAbsolute').mockReturnValue(false)
    let files = list(['/p/a.ts'])
    vi.restoreAllMocks()

    expect(files).toStrictEqual([])
  })

  it('leaves out a file whose switched text ran, but for an id that Bun asked nothing about', () => {
    expect(
      list(['/p/a.ts?at=10:35.ts', 'own:/p/b.ts', '/p/b.ts?fresh=0.5'], {
        asked: ['/p/a.ts?at=10:35.ts'],
        served: ['/p/a.ts', '/p/b.ts'],
      }),
    ).toStrictEqual(['/p/b.ts'])
  })
})
