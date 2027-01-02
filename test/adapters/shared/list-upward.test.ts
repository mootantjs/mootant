import { describe, expect, it } from 'vitest'

import { listUpward } from '../../../adapters/shared/list-upward'

describe('listUpward', () => {
  it('lists a directory and those above it up to the root of the file system', () => {
    expect(listUpward('/p/packages/app')).toStrictEqual([
      '/p/packages/app',
      '/p/packages',
      '/p',
      '/',
    ])
    expect(listUpward('/')).toStrictEqual(['/'])
  })
})
