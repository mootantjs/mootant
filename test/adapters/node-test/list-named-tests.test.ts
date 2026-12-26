import { writeFile, symlink, mkdtemp, chmod, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { listNamedTests } from '../../../adapters/node-test/list-named-tests'

/**
 * Temporary folder of the current test.
 */
let root = ''

/**
 * Lists the test files of a folder.
 *
 * @param folder - Path relative to the temporary folder.
 * @param options - What differs from JavaScript without links and dot folders.
 * @returns Sorted relative paths.
 */
function list(
  folder: string,
  options: Partial<Parameters<typeof listNamedTests>[1]> = {},
): string[] {
  return listNamedTests(path.join(root, folder), {
    typescript: false,
    follow: false,
    hidden: false,
    ...options,
  })
    .map(file => path.relative(root, file))
    .toSorted()
}

describe('listNamedTests', () => {
  beforeEach(async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-named-')))
    await Promise.all(
      [
        'a.test.js',
        'b-test.mjs',
        'c_test.cjs',
        'd.test.ts',
        'test-e.js',
        'test.js',
        'test.mts',
        'attest.js',
        'testing.js',
        'a.test.json',
        'lib/test/f.js',
        'lib/test/sub/g.cts',
        'lib/test/h.txt',
        'lib/plain.js',
        '.dot/i.test.js',
        '.p.test.js',
        'node_modules/j/j.test.js',
        'node_modules/k.test.js',
        'linked/l.test.js',
      ].map(async name => {
        let file = path.join(root, 'project', name)
        await mkdir(path.dirname(file), { recursive: true })
        await writeFile(file, '')
      }),
    )
    await symlink('linked', path.join(root, 'project/link'))
    await symlink('a.test.js', path.join(root, 'project/m.test.js'))
    await symlink('missing.js', path.join(root, 'project/n.test.js'))
    await symlink('linked', path.join(root, 'project/o.test.js'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('lists the scripts named as tests, and every one in a folder named test', () => {
    expect(list('project')).toStrictEqual([
      'project/a.test.js',
      'project/b-test.mjs',
      'project/c_test.cjs',
      'project/lib/test/f.js',
      'project/linked/l.test.js',
      'project/test-e.js',
      'project/test.js',
    ])
    expect(list('project/lib/test', { typescript: true })).toStrictEqual([
      'project/lib/test/f.js',
      'project/lib/test/sub/g.cts',
    ])
  })

  it('takes TypeScript files when they are scripts too', () => {
    expect(
      list('project', { typescript: true }).filter(file => file.endsWith('ts')),
    ).toStrictEqual([
      'project/d.test.ts',
      'project/lib/test/sub/g.cts',
      'project/test.mts',
    ])
  })

  it('takes files with a dot and links to files, and enters such folders, when told', () => {
    let own = list('project')

    expect(
      list('project', { hidden: true }).filter(file => !own.includes(file)),
    ).toStrictEqual(['project/.dot/i.test.js', 'project/.p.test.js'])
    expect(
      list('project', { follow: true }).filter(file => !own.includes(file)),
    ).toStrictEqual([
      'project/link/l.test.js',
      'project/m.test.js',
      'project/o.test.js/l.test.js',
    ])
  })

  it('searches node_modules only when it is the given folder', () => {
    expect(list('project/node_modules')).toStrictEqual([
      'project/node_modules/j/j.test.js',
      'project/node_modules/k.test.js',
    ])
  })

  it('finds nothing in a folder it cannot read', async () => {
    let folder = path.join(root, 'project/linked')
    await chmod(folder, 0o000)

    expect(list('project/linked')).toStrictEqual([])

    await chmod(folder, 0o755)
  })
})
