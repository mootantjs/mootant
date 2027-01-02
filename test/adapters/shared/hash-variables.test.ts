import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'

import { PACKAGE_MANAGER_PATH } from '../../../adapters/shared/package-manager-path'
import { hashVariables } from '../../../adapters/shared/hash-variables'

/**
 * Hashes a value as the cache does.
 *
 * @param value - Value of a variable.
 * @returns SHA-256 in hex.
 */
function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

describe('hashVariables', () => {
  let setup = '/home/runner/setup-pnpm/node_modules/.bin/global/v11'
  let pnpm = 'node_modules/.pnpm/pnpm@12.31.0/node_modules/pnpm/pnpm'

  it('hashes each value that is set', () => {
    expect(hashVariables({ C: undefined, EMPTY: '', A: 'one' })).toStrictEqual({
      EMPTY: hash(''),
      A: hash('one'),
    })
  })

  it('hashes a variable named __proto__ as any other', () => {
    let hashes = hashVariables(Object.fromEntries([['__proto__', 'one']]))

    expect(Object.entries(hashes)).toStrictEqual([['__proto__', hash('one')]])
  })

  it.each([
    ['', '/'],
    [' on Windows', '\\'],
  ])(
    'hashes the path of a pnpm that a job of GitHub Actions installed without its random folder besides%s',
    (_, separator) => {
      let path = `${setup}/8fd-18f6b3b6e677442f-0/${pnpm}`.replaceAll(
        '/',
        separator,
      )
      let listed = `${setup}/*/${pnpm}`.replaceAll('/', separator)

      expect(
        hashVariables({ [PACKAGE_MANAGER_PATH.exact]: path }),
      ).toStrictEqual({
        [PACKAGE_MANAGER_PATH.listed]: hash(listed),
        [PACKAGE_MANAGER_PATH.exact]: hash(path),
      })
    },
  )

  it.each([
    ['of another variable', 'PNPM', `${setup}/8fd-18f6b3b6e677442f-0/${pnpm}`],
    [
      'of a pnpm that no job installed',
      'npm_execpath',
      `/home/me/pnpm/global/v11/8fd-18f6b3b6e677442f-0/${pnpm}`,
    ],
  ])('hashes only the whole path %s', (_, name, path) => {
    expect(hashVariables({ [name]: path })).toStrictEqual({
      [name]: hash(path),
    })
  })
})
