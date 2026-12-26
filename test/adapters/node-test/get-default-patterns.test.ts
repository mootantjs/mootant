import { describe, expect, it } from 'vitest'

import { getDefaultPatterns } from '../../../adapters/node-test/get-default-patterns'

describe('getDefaultPatterns', () => {
  it("gives Node's globs, with TypeScript when it loads", () => {
    expect(getDefaultPatterns('node', false)).toStrictEqual([
      '**/test.{cjs,mjs,js}',
      '**/{test/**/*,test-*,*[-._]test}.@(cjs|mjs|js)',
    ])
    expect(getDefaultPatterns('node', true)).toStrictEqual([
      '**/test.{cjs,mjs,js,cts,mts,ts}',
      '**/{test/**/*,test-*,*[-._]test}.@(cjs|mjs|js|cts|mts|ts)',
    ])
  })

  it('gives the glob that tsx hands to Node', () => {
    expect(getDefaultPatterns('tsx', false)).toStrictEqual([
      '**/{test,test/**/*,test-*,*[-._]test}.?(c|m)@(t|j)s',
    ])
  })

  it('gives the patterns of better-node-test and borp', () => {
    expect(getDefaultPatterns('bnt', false)).toStrictEqual([
      '**/*.{test,spec}.{js,ts}',
    ])
    expect(getDefaultPatterns('borp', false)).toStrictEqual([
      '**/*.test.{cjs,mjs,js}',
    ])
    expect(getDefaultPatterns('borp', true)).toStrictEqual([
      '**/*.test.{cjs,mjs,js,cts,mts,ts}',
    ])
  })
})
