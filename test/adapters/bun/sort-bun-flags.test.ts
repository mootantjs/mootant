/* Cspell:words tadd xtadd */

import { describe, expect, it } from 'vitest'

import type { BunFlags } from '../../../adapters/bun/types/bun-flags'

import { createWarning } from '../../../adapters/shared/create-warning'
import { sortBunFlags } from '../../../adapters/bun/sort-bun-flags'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Makes the sorted words of a command.
 *
 * @param fields - What differs from those of plain `bun test`.
 * @returns The sorted words.
 */
function createFlags(fields: Partial<BunFlags> = {}): BunFlags {
  return {
    diagnostics: [],
    isolation: null,
    parallel: false,
    processes: null,
    config: null,
    folder: null,
    preloads: [],
    choice: [],
    before: [],
    after: [],
    files: [],
    ...fields,
  }
}

describe('sortBunFlags', () => {
  it('sorts the words of a command, with each kept flag as one word on its side of test', () => {
    expect(
      sortBunFlags({
        after: [
          'src',
          '--timeout',
          '100',
          '--only',
          '-t',
          'adds up',
          '--path-ignore-patterns',
          'e2e/**',
          '--files-from=list.txt',
          'lib/a.test.ts',
          '--config=my.toml',
          '--define=A=B',
        ],
        before: ['--smol', '--env-file', '.env.test', '--cwd=app'],
      }),
    ).toStrictEqual(
      createFlags({
        after: [
          '--timeout=100',
          '--only',
          '--test-name-pattern=adds up',
          '--define=A=B',
        ],
        choice: ['--path-ignore-patterns=e2e/**', '--files-from=list.txt'],
        before: ['--smol', '--env-file=.env.test'],
        files: ['src', 'lib/a.test.ts'],
        config: 'my.toml',
        folder: 'app',
      }),
    )
  })

  it('puts the modules of the flags in the order Bun loads them', () => {
    expect(
      sortBunFlags({
        after: ['--require', 'c', '--preload=d', '-r', 'e'],
        before: ['--import', 'a', '--preload', 'b'],
      }).preloads,
    ).toStrictEqual(['b', 'd', 'e', 'c', 'a'])
  })

  it('takes the last config', () => {
    expect(
      sortBunFlags({
        before: ['--config=a.toml', '--config'],
        after: ['-c=b.toml'],
      }),
    ).toStrictEqual(createFlags({ config: 'b.toml' }))
  })

  it.each([['--config'], ['--config='], ['-c'], ['-c./b.toml'], ['-uc']])(
    'takes the config of the root for a last %s, as Bun does',
    word => {
      expect(
        sortBunFlags({ before: ['--config=a.toml'], after: [word] }),
      ).toMatchObject({ config: null, after: [], files: [] })
    },
  )

  it.each([
    '--coverage',
    '--coverage-reporter=lcov',
    '--reporter=dots',
    '--reporter-outfile=a.xml',
    '--dots',
    '--only-failures',
    '--no-clear-screen',
    '--bail',
    '--bail=3',
    '--randomize',
    '--seed=1',
    '--no-isolate',
    '--timings=a.json',
    '--update-timings',
    '--watch-kill-signal=SIGINT',
    '--pass-with-no-tests',
    '--inspect-brk=1',
    '--cpu-prof',
    '--heap-prof-dir=a',
    '--trace-event-categories=a',
    '--parallel-delay=5',
  ])('leaves %s out without a word', flag => {
    expect(sortBunFlags({ before: [flag], after: [flag] })).toStrictEqual(
      createFlags(),
    )
  })

  it.each([
    '--watch',
    '--hot',
    '--changed',
    '--shard',
    '--rerun-each',
    '--check',
    '--aot',
    '--aot-graph-fd',
    '--no-compile-function-source',
    '--runExternalCode',
  ])('leaves %s out with a warning, with its value', flag => {
    expect(sortBunFlags({ after: [`${flag}=1`], before: [] })).toStrictEqual(
      createFlags({
        diagnostics: [createWarning(`mootant ignores ${flag} of bun test.`)],
      }),
    )
  })

  it('writes no snapshots', () => {
    let warning = createWarning(
      'mootant never writes snapshots, so it ignores --update-snapshots of bun test.',
    )

    expect(
      sortBunFlags({ before: ['--update-snapshots'], after: ['-u', 'src'] }),
    ).toStrictEqual(
      createFlags({ diagnostics: [warning, warning], files: ['src'] }),
    )
  })

  it.each([
    ['--parallel', null],
    ['--parallel=4', 4],
    ['--parallel=0', null],
    ['--parallel=all', null],
  ])('reads the processes of %s', (flag, processes) => {
    expect(sortBunFlags({ after: [flag], before: [] })).toStrictEqual(
      createFlags({ isolation: '--isolate', parallel: true, processes }),
    )
  })

  it.each<[string, string, string | null]>([
    ['', '--isolate', '--isolate'],
    ['--isolate=global', '', '--isolate'],
    ['', '--isolate=modules', '--isolate=modules'],
    ['--isolate=modules', '--isolate', '--isolate'],
    ['--isolate', '--isolate=modules', '--isolate=modules'],
    ['', '--parallel', '--isolate'],
    ['--isolate=modules', '--parallel=2', '--isolate=modules'],
    ['--no-isolate', '--isolate', null],
    ['--parallel', '--no-isolate', null],
    ['--isolate=modules', '--no-isolate', null],
    ['--smol', '--only', null],
  ])(
    'tells how a run of several files isolates them, with %s before test and %s after it',
    (before, after, isolation) => {
      expect(
        sortBunFlags({
          before: before === '' ? [] : [before],
          after: after === '' ? [] : [after],
        }).isolation,
      ).toBe(isolation)
    },
  )

  it.each([
    ['-tadd', ['--test-name-pattern=add']],
    ['-t=add', ['--test-name-pattern=add']],
    ['-d=A=B', ['--define=A=B']],
    ['-l=.md:text', ['--loader=.md:text']],
    ['-p=1', ['--print=1']],
    ['-e=1', ['--eval=1']],
    ['-xy', ['-x', '-y']],
    ['-x=1', ['-x=1']],
    ['-xtadd', ['-x', '--test-name-pattern=add']],
    ['-', []],
  ])('reads the short flags of %s', (word, after) => {
    expect(sortBunFlags({ after: [word], before: [] })).toStrictEqual(
      createFlags({ files: word === '-' ? ['-'] : [], after }),
    )
  })

  it('takes the next word only for the value of a flag that has to have one, even when it looks like a flag', () => {
    expect(
      sortBunFlags({
        after: ['--unknown', 'a', '--todo', 'b', '--timeout', '-1', '--retry'],
        before: [],
      }),
    ).toStrictEqual(
      createFlags({
        after: ['--unknown', '--todo', '--timeout=-1', '--retry='],
        files: ['a', 'b'],
      }),
    )
  })

  it('takes every word after two dashes for a path or filter', () => {
    expect(
      sortBunFlags({ after: ['a', '--', '--only', '-t', '--'], before: [] }),
    ).toStrictEqual(createFlags({ files: ['a', '--only', '-t', '--'] }))
  })

  it.each([
    '$ARGS',
    `\${ARGS}`,
    '$@',
    '$*',
    '$1',
    `\${ARGS:-15}`,
    '$PWD/tsconfig.json',
    '.env.$MODE',
  ])(
    'leaves out %s, whose variable it cannot know, with the flag that takes it',
    word => {
      expect(
        sortBunFlags({ after: [word, '--timeout', word, 'src'], before: [] }),
      ).toStrictEqual(
        createFlags({
          diagnostics: [
            createWarning(`mootant ignores ${word} of bun test.`),
            createWarning(`mootant ignores --timeout ${word} of bun test.`),
          ],
          files: ['src'],
        }),
      )
    },
  )

  it('shows such a word without the marks of what the shell keeps', () => {
    expect(
      sortBunFlags({ after: [`$DIR/${KEPT}*.ts`], before: [] }).diagnostics,
    ).toStrictEqual([createWarning('mootant ignores $DIR/*.ts of bun test.')])
  })

  it('takes the marks of the shell out of the flags and the paths, whose globs the shell expanded already', () => {
    expect(
      sortBunFlags({
        after: [
          '-t',
          `a${KEPT}*b${KEPT}$`,
          `src/${KEPT}*.ts`,
          `${KEPT}$ARGS`,
          `--no-such-flag ${KEPT}*.ts`,
        ],
        before: ['--config=a', `--preload=${KEPT}*.ts`],
      }),
    ).toStrictEqual(
      createFlags({
        after: ['--test-name-pattern=a*b$', '--no-such-flag *.ts'],
        files: ['src/*.ts', '$ARGS'],
        preloads: ['*.ts'],
        config: 'a',
      }),
    )
  })
})
