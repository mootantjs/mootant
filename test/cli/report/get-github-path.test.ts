import { describe, expect, it } from 'vitest'

import { getGithubPath } from '../../../cli/report/get-github-path'

describe('getGithubPath', () => {
  it.each([
    { expected: 'src/cart.ts', file: 'src/cart.ts', base: '' },
    {
      expected: 'packages/app/src/cart.ts',
      base: 'packages/app',
      file: 'src/cart.ts',
    },
    {
      expected: 'packages/shared/a.ts',
      file: '../shared/a.ts',
      base: 'packages/app',
    },
    {
      expected: '/work/app/src/cart.ts',
      file: 'src/cart.ts',
      base: '/work/app',
    },
    {
      expected: 'C:/work/app/src/cart.ts',
      file: 'src/cart.ts',
      base: 'C:/work/app',
    },
    { expected: 'D:/lib/a.ts', base: 'C:/work/app', file: 'D:/lib/a.ts' },
  ])('names $file of $base as $expected', ({ expected, base, file }) => {
    expect(getGithubPath(file, base)).toBe(expected)
  })

  it.each([
    { file: '../shared/a.ts', base: '' },
    { file: '../../../a.ts', base: 'packages/app' },
    { base: 'packages/app', file: 'D:/lib/a.ts' },
  ])('leaves out $file of $base, outside the repository', ({ base, file }) => {
    expect(getGithubPath(file, base)).toBeNull()
  })
})
