import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { realpath, symlink, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createFileFinder } from '../../../core/typecheck/create-file-finder'
import { writePackage } from '../../helpers/write-package'

/**
 * Real path of the temporary directory of the files.
 */
let directory = ''

describe('createFileFinder', () => {
  beforeAll(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-finder-')),
    )
    await writePackage(
      path.join(directory, 'project'),
      { private: true },
      { 'price.ts': '', 'total.ts': '' },
    )
    await symlink(path.join(directory, 'project'), path.join(directory, 'link'))
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('finds a file by the path the program gives it', () => {
    let price = path.join(directory, 'project/price.ts')
    let find = createFileFinder(() => [price, path.join(directory, 'gone.ts')])

    expect(find(price)).toBe(price)
  })

  it('finds a file the program names through a link by its real path', () => {
    let linked = path.join(directory, 'link/price.ts')
    let find = createFileFinder(() => [linked])

    expect(find(path.join(directory, 'project/price.ts'))).toBe(linked)
    expect(find(path.join(directory, 'project/total.ts'))).toBeNull()
  })

  it('asks for the files of the program once, by the first search', () => {
    let listSources = vi.fn(() => [path.join(directory, 'project/price.ts')])
    let find = createFileFinder(listSources)

    expect(listSources).not.toHaveBeenCalled()

    find(path.join(directory, 'project/price.ts'))
    find(path.join(directory, 'project/total.ts'))

    expect(listSources).toHaveBeenCalledExactlyOnceWith()
  })
})
