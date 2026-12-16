import { describe, expect, it, vi } from 'vitest'

import { getVitePath } from '../../../adapters/vitest/get-vite-path'

vi.mock(import('node:path'), async importOriginal => {
  let actual = await importOriginal()
  return { ...actual, default: actual.win32 }
})

describe('getVitePath', () => {
  it('turns the separators of Windows into slashes, as Vite gives its ids', () => {
    expect(getVitePath('D:\\a\\shop\\src\\math.js')).toBe(
      'D:/a/shop/src/math.js',
    )
  })
})
