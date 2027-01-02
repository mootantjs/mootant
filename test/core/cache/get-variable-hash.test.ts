import { afterEach, describe, expect, it, vi } from 'vitest'

import { getVariableHash } from '../../../core/cache/get-variable-hash'

/**
 * Hashes of the variables of two projects.
 */
let variables = {
  '': { 'provide=url': 'url', MODE: 'mode', Path: 'path', '*': 'all' },
  web: { MODE: 'web' },
}

describe('getVariableHash', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('finds the hash of a variable of the project', () => {
    expect(getVariableHash(variables, '', 'MODE')).toBe('mode')
    expect(getVariableHash(variables, 'web', 'MODE')).toBe('web')
    expect(getVariableHash(variables, '', '*')).toBe('all')
  })

  it.each(['linux', 'win32'] as const)(
    'finds none for a variable or project that is not there on %s',
    platform => {
      vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)

      expect(getVariableHash(variables, '', 'UNSET')).toBeNull()
      expect(getVariableHash(variables, '', 'toString')).toBeNull()
      expect(getVariableHash(variables, 'web', 'PATH')).toBeNull()
      expect(getVariableHash(variables, 'node', 'MODE')).toBeNull()
    },
  )

  it('finds a variable by its name in another letter case on Windows alone', () => {
    let platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')

    expect(getVariableHash(variables, '', 'PATH')).toBe('path')
    expect(getVariableHash(variables, '', 'mode')).toBe('mode')

    platform.mockReturnValue('linux')

    expect(getVariableHash(variables, '', 'PATH')).toBeNull()
  })

  it('tells provided keys apart by their letter case on Windows too', () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')

    expect(getVariableHash(variables, '', 'provide=url')).toBe('url')
    expect(getVariableHash(variables, '', 'provide=URL')).toBeNull()
  })
})
