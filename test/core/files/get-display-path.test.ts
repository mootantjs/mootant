import { onTestFinished, describe, expect, it, vi } from 'vitest'

import { getDisplayPath } from '../../../core/files/get-display-path'

describe('getDisplayPath', () => {
  it.each([
    ['/work/src/cart.ts', 'src/cart.ts'],
    ['/work/src/b/../cart.ts', 'src/cart.ts'],
    ['/elsewhere/cart.ts', '../elsewhere/cart.ts'],
    ['/work', '.'],
    ['/work/src/cafe\u{301}.ts', 'src/caf\u{E9}.ts'],
  ])('prints %s as %s', (absolute, expected) => {
    expect(getDisplayPath(absolute, '/work')).toBe(expected)
  })

  it('prints the path of Windows with slashes', async () => {
    vi.resetModules()
    vi.doMock(import('node:path'), async importOriginal => {
      let original = await importOriginal()
      return { ...original, default: original.default.win32 }
    })
    onTestFinished(() => {
      vi.doUnmock('node:path')
      vi.resetModules()
    })
    let windows = await import('../../../core/files/get-display-path')

    expect(windows.getDisplayPath('C:\\work\\src\\cart.ts', 'C:\\work')).toBe(
      'src/cart.ts',
    )
  })
})
