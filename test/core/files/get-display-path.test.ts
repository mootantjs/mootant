import { onTestFinished, describe, expect, it, vi } from 'vitest'

import { getDisplayPath } from '../../../core/files/get-display-path'

/**
 * The combining acute accent, U+0301, which turns the `e` before it into `é` in
 * the decomposed form.
 */
const COMBINING_ACUTE_ACCENT = '\u{301}'

/**
 * The letter é as one code point, U+00E9, as the composed form writes it.
 */
const E_WITH_ACUTE = '\u{E9}'

describe('getDisplayPath', () => {
  it.each([
    ['/work/src/cart.ts', 'src/cart.ts'],
    ['/work/src/b/../cart.ts', 'src/cart.ts'],
    ['/elsewhere/cart.ts', '../elsewhere/cart.ts'],
    ['/work', '.'],
    [`/work/src/cafe${COMBINING_ACUTE_ACCENT}.ts`, `src/caf${E_WITH_ACUTE}.ts`],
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
