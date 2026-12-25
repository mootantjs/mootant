import { describe, expect, it } from 'vitest'

import { describeChildFiles } from '../../../adapters/bun/describe-child-files'

describe('describeChildFiles', () => {
  it('names the file that loaded in a process or worker of the tests, with the test file', () => {
    expect(
      describeChildFiles(new Map([['/p/src/a.ts', '/p/a.test.ts']]), '/p'),
    ).toStrictEqual({
      message:
        'mootant cannot switch mutants in processes and workers that tests start. 1 mutated file runs there, so a survivor or a mutant without coverage in it may be false: src/a.ts (a.test.ts).',
      code: 'unswitched-child',
      severity: 'warning',
      column: null,
      line: null,
      file: null,
    })
  })

  it('names the first five of more files, sorted', () => {
    let files = ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map(
      (name): [string, string] => [`/p/${name}.ts`, '/p/x.test.ts'],
    )

    expect(describeChildFiles(new Map(files), '/p').message).toBe(
      'mootant cannot switch mutants in processes and workers that tests start. 7 mutated files run there, so a survivor or a mutant without coverage in them may be false: a.ts (x.test.ts), b.ts (x.test.ts), c.ts (x.test.ts), d.ts (x.test.ts), e.ts (x.test.ts) and 2 more.',
    )
  })
})
