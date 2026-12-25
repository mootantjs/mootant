import { describe, expect, it } from 'vitest'
import path from 'node:path'

import { getGlobWalk } from '../../../adapters/shared/get-glob-walk'

describe('getGlobWalk', () => {
  it.each([
    ['src/**/*.ts', '/p/src', Infinity],
    ['src/*/{a,**}', '/p/src', Infinity],
    ['*.ts', '/p', 0],
    ['src/{a,b}.ts', '/p/src', 0],
    ['src/{a/b,c}/*.ts', '/p/src', 2],
    ['src/a?.ts', '/p/src', 0],
    ['packages/*/src/*.ts', '/p/packages', 2],
    ['../shared/[ab]/', '/shared', 1],
    ['/data/!(a)', '/data', 0],
    ['/*/data/*.json', '/', 2],
    ['src//a/*.ts', '/p/src/a', 0],
    [String.raw`src\*\a.ts`, '/p', Infinity],
    [
      'packages/@company/parser/**/*.ts',
      '/p/packages/@company/parser',
      Infinity,
    ],
    ['app/(site)/+page/a!/*.ts', '/p/app/(site)/+page/a!', 0],
    ['src/@(a|b)/*.ts', '/p/src', 1],
    ['src/+(a)/*.ts', '/p/src', 1],
    ['src/?(a)/*.ts', '/p/src', 1],
    ['!src/*.ts', '/p', 1],
    ['src/a.ts', '/p/src/a.ts', 0],
    ['.', '/p', 0],
  ])('finds where %s starts to walk', (pattern, directory, depth) => {
    expect(getGlobWalk(pattern, path.resolve('/p'))).toStrictEqual({
      directory: path.resolve(directory),
      depth,
    })
  })

  it('starts one level up for every .. after the fixed segments', () => {
    expect(getGlobWalk('a/b/*/../../c/*.ts', path.resolve('/p'))).toStrictEqual(
      { directory: path.resolve('/p'), depth: 4 },
    )
  })
})
