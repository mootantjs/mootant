import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, readFile, readdir, rm } from 'node:fs/promises'
import path from 'node:path'

import type { DryRunResult } from '../../../types/adapter/dry-run-result'
import type { BunHandle } from '../../../adapters/bun/types/bun-handle'
import type { DryTest } from '../../../types/adapter/dry-test'

import { createTestProcessOutcome } from '../../helpers/create-test-process-outcome'
import { findWholeRunFiles } from '../../../adapters/bun/find-whole-run-files'
import { createDryRunRequest } from '../../helpers/create-dry-run-request'
import { createBunDryFile } from '../../helpers/create-bun-dry-file'
import { createBunHandle } from '../../helpers/create-bun-handle'
import { createTryFacts } from '../../helpers/create-try-facts'
import { askBun } from '../../../adapters/bun/ask-bun'

vi.mock(import('../../../adapters/bun/ask-bun'), () => ({ askBun: vi.fn() }))

/**
 * What the message says of the files that it names.
 */
const CAUSE =
  "in the project's whole run. Such a file may need another test file, for example one that sets globals or registers hooks: import what it needs, or load it with preload under [test] in bunfig.toml."

/**
 * What it says as well when test files ran at the same time.
 */
const CLASH =
  'It may also share a port, a path or a database with files that run at the same time: set --concurrency 1.'

/**
 * End of the message, after `If bun test ./<file>`.
 */
const BROKEN = 'passes, what mootant adds to a test process breaks it.'

/**
 * Elements in the cases of a report by the outcome of the test.
 */
const OUTCOMES = {
  failed: '<failure type="Error" message="no">Error: no</failure>',
  skipped: '<skipped />',
  passed: '',
}

/**
 * Character that XML does not have.
 */
const LOST = String.fromCodePoint(0)

/**
 * Codes with which Bun starts and ends red text.
 */
const [RED, RESET] = [31, 0].map(
  code => `${String.fromCodePoint(0x1b)}[${code}m`,
) as [string, string]

/**
 * Test files of the project in the order Bun runs them.
 */
const [FIRST, SECOND, THIRD] = ['/p/b.test.ts', '/p/a.test.ts', '/p/c.test.ts']

/**
 * Session of the current test.
 */
let handle: BunHandle

/**
 * Looks for the files of a dry run that pass in the whole run, after an
 * instrumented dry run of the same files with the same result.
 *
 * @param tests - Tests of the dry run.
 * @param unloaded - Files that failed outside their tests, in both runs.
 * @returns Resolves when no file passes in the whole run.
 */
function find(tests: DryTest[], unloaded: string[] = []): Promise<void> {
  let { dry } = handle.state
  dry.clear()
  for (let file of unloaded) {
    let entry = { loadFailed: true }
    dry.set(file, createBunDryFile(file, { time: 1000, entry }))
  }
  for (let test of tests) {
    let { file } = test
    let seen = dry.get(file) ?? createBunDryFile(file, { time: 1000 })
    seen.tests.push(test)
    dry.set(file, seen)
  }
  return findWholeRunFiles(
    handle,
    createDryRunRequest({ instrumented: false }),
    {
      files: Array.from(dry.values(), ({ entry }) => entry),
      mismatched: [],
      outside: [],
      served: [],
      hung: [],
      tests,
    },
  )
}

/**
 * Makes the whole run write a report and print a text.
 *
 * @param suites - Name and outcome of each test, for each file of the run.
 * @param printed - Text of its output, where Bun prints the errors.
 */
function mockWholeRun(
  suites: [string, keyof typeof OUTCOMES][][],
  printed = '',
): void {
  vi.mocked(askBun).mockImplementation(async () => {
    let { context, state } = handle
    let lines = suites.map(
      cases =>
        `<testsuite name="any">${cases
          .map(
            ([name, outcome]) =>
              `<testcase name="${name}" time="0">${OUTCOMES[outcome]}</testcase>`,
          )
          .join('')}</testsuite>`,
    )
    await writeFile(
      path.join(context.workDirectory, 'report', `${state.reports}.xml`),
      `<testsuites name="bun test">${lines.join('')}</testsuites>`,
    )
    return { ...createTestProcessOutcome([]), printed }
  })
}

/**
 * Builds a test of a dry run with its one try.
 *
 * @param file - Absolute path of its test file.
 * @param failed - How its one try ended: true for a failure.
 * @param fields - Its full name, `x` without one, and whether its try skipped
 *   itself.
 * @returns What the core gets of it.
 */
function createTest(
  file: string,
  failed: boolean,
  fields: { skipped?: boolean; name?: string } = {},
): DryTest {
  let { skipped = false, name = 'x' } = fields
  return {
    tries: [createTryFacts({ skipped, failed })],
    id: `${file} ${name}`,
    project: '',
    line: null,
    file,
    name,
  }
}

describe('findWholeRunFiles', () => {
  beforeEach(async () => {
    handle = await createBunHandle({
      files: [FIRST, SECOND, THIRD],
      switched: [],
    })
  })

  afterEach(async () => {
    vi.mocked(askBun).mockReset()
    await rm(handle.context.workDirectory, { recursive: true, force: true })
  })

  it('runs the whole suite once in one process, in the order of Bun, and stops naming the file that passes there', async () => {
    mockWholeRun([
      [['x', 'passed']],
      [['x', 'passed']],
      [
        ['x', 'failed'],
        ['(unnamed)', 'passed'],
      ],
    ])
    let { workDirectory } = handle.context

    await expect(
      find([
        createTest(FIRST, true),
        createTest(SECOND, false),
        createTest(THIRD, true),
      ]),
    ).rejects.toThrow(
      new Error(
        `b.test.ts fails when mootant runs it alone, but passes ${CAUSE} ${CLASH} If bun test ./b.test.ts ${BROKEN}`,
      ),
    )
    expect(vi.mocked(askBun)).toHaveBeenCalledExactlyOnceWith(
      {
        directory: workDirectory,
        context: handle.context,
        groups: handle.groups,
        env: handle.env,
      },
      {
        args: [
          'test',
          '--reporter=junit',
          `--reporter-outfile=${path.join(workDirectory, 'report', '1.xml')}`,
          `--files-from=${path.join(workDirectory, 'whole-run.txt')}`,
        ],
        out: path.join(workDirectory, 'whole-run.jsonl'),
        limit: 63_000,
        bun: '/b/bun',
      },
    )
    await expect(
      readFile(path.join(workDirectory, 'whole-run.txt'), 'utf8'),
    ).resolves.toBe([FIRST, SECOND, THIRD].join('\n'))
    await expect(
      readdir(path.join(workDirectory, 'report')),
    ).resolves.toStrictEqual([])
  })

  it.each([
    ['ran alone in the dry run', 2, [createTest(FIRST, true)]],
    [
      'ran one after another',
      1,
      [createTest(FIRST, true), createTest(SECOND, false)],
    ],
  ])(
    'does not blame files that run at the same time when the file %s',
    async (_, workers, tests) => {
      mockWholeRun([[['x', 'passed']], [], []])
      handle.workers = workers

      await expect(find(tests)).rejects.toThrow(
        new Error(
          `b.test.ts fails when mootant runs it alone, but passes ${CAUSE} If bun test ./b.test.ts ${BROKEN}`,
        ),
      )
    },
  )

  it('runs nothing in a project with one test file', async () => {
    handle.order = [FIRST]
    await find([createTest(FIRST, true)])

    expect(askBun).not.toHaveBeenCalled()
  })

  it('isolates the files from each other when the test command does', async () => {
    mockWholeRun([[], [], []])
    handle.isolation = '--isolate=modules'
    await find([createTest(FIRST, true)])
    let [[, { args }]] = vi.mocked(askBun).mock.calls as [
      Parameters<typeof askBun>,
    ]

    expect(args.at(-2)).toBe('--isolate=modules')
  })

  it.each<[string, { hung: DryRunResult['hung']; instrumented: boolean }]>([
    ['with switched files', { instrumented: true, hung: [] }],
    [
      'that reported a hang, which the core stops on before failures',
      { hung: [{ file: SECOND, test: null, name: null }], instrumented: false },
    ],
  ])('runs nothing after a dry run %s', async (_, { instrumented, hung }) => {
    let test = createTest(FIRST, true)
    let dry = createBunDryFile(FIRST, { tests: [test] })
    handle.state.dry.set(FIRST, dry)
    await findWholeRunFiles(handle, createDryRunRequest({ instrumented }), {
      files: [dry.entry],
      mismatched: [],
      tests: [test],
      outside: [],
      served: [],
      hung,
    })

    expect(askBun).not.toHaveBeenCalled()
  })

  it('runs nothing when no failure is real, as a test that failed only now', async () => {
    let dry = createBunDryFile(FIRST, { tests: [createTest(FIRST, false)] })
    handle.state.dry.set(FIRST, dry)
    await findWholeRunFiles(
      handle,
      createDryRunRequest({ instrumented: false }),
      {
        tests: [createTest(FIRST, true)],
        files: [dry.entry],
        mismatched: [],
        outside: [],
        served: [],
        hung: [],
      },
    )

    expect(askBun).not.toHaveBeenCalled()
  })

  it.each<
    [
      string,
      {
        suite: Parameters<typeof mockWholeRun>[0][number]
        unloaded?: string[]
        tests: DryTest[]
      },
    ]
  >([
    [
      'a test failed there',
      { tests: [createTest(FIRST, true)], suite: [['x', 'failed']] },
    ],
    [
      'a test was skipped there',
      {
        suite: [
          ['x', 'skipped'],
          ['y', 'passed'],
        ],
        tests: [createTest(FIRST, true)],
      },
    ],
    [
      'a test of its own run did not run there',
      {
        tests: [
          createTest(FIRST, true),
          createTest(FIRST, false, { name: 'y' }),
        ],
        suite: [['x', 'passed']],
      },
    ],
    [
      'only one of two tests of a name ran there',
      {
        tests: [createTest(FIRST, true), createTest(FIRST, false)],
        suite: [['x', 'passed']],
      },
    ],
    [
      'another test of the file failed there',
      {
        suite: [
          ['x', 'passed'],
          ['z', 'failed'],
        ],
        tests: [createTest(FIRST, true)],
      },
    ],
    [
      'it failed outside its tests alone and no test of it passed there',
      { suite: [['x', 'skipped']], unloaded: [FIRST], tests: [] },
    ],
  ])('lets the result stand when %s', async (_, { unloaded, suite, tests }) => {
    mockWholeRun([suite, [['x', 'passed']], [['y', 'passed']]])

    await expect(find(tests, unloaded)).resolves.toBeUndefined()
    expect(vi.mocked(askBun).mock.calls).toHaveLength(1)
  })

  it('lets the result stand without a whole report, or with one of other files', async () => {
    vi.mocked(askBun).mockResolvedValue({
      ...createTestProcessOutcome([], { hung: true, code: null }),
      printed: '',
    })

    await expect(find([createTest(FIRST, true)])).resolves.toBeUndefined()

    mockWholeRun([[['x', 'passed']]])

    await expect(find([createTest(FIRST, true)])).resolves.toBeUndefined()
    expect(askBun).toHaveBeenCalledTimes(2)
  })

  it.each<[string, string, Parameters<typeof mockWholeRun>[0][number]]>([
    ['Bun counts one error outside tests', ' 1 pass\n 0 fail\n 1 error\n', []],
    [
      'Bun counts several in color',
      ` 1 pass\n${RED} 1 fail${RESET}\n ${RED}2 errors${RESET}\n`,
      [],
    ],
    [
      'a suite hook of any file failed there',
      ' 1 pass\n 1 fail\n',
      [['(unnamed)', 'failed']],
    ],
  ])('lets the result stand when %s', async (_, printed, suite) => {
    mockWholeRun([[['x', 'passed']], suite, []], printed)

    await expect(find([createTest(FIRST, true)])).resolves.toBeUndefined()
    await expect(find([], [FIRST])).resolves.toBeUndefined()
    expect(askBun).toHaveBeenCalledTimes(2)
  })

  it('names the files that pass there as a sorted list, and only those that failed for real', async () => {
    mockWholeRun([
      [
        ['x', 'passed'],
        ['y', 'skipped'],
      ],
      [
        ['x', 'passed'],
        ['x', 'passed'],
      ],
      [['x', 'passed']],
    ])

    await expect(
      find(
        [
          createTest(FIRST, true),
          createTest(FIRST, false, { skipped: true, name: 'y' }),
          createTest(SECOND, true),
          createTest(SECOND, true),
        ],
        [THIRD],
      ),
    ).rejects.toThrow(
      new Error(
        `a.test.ts, b.test.ts and c.test.ts fail when mootant runs each file alone, but pass ${CAUSE} ${CLASH} If bun test ./a.test.ts ${BROKEN}`,
      ),
    )
    await expect(
      find([
        createTest(FIRST, true),
        createTest(SECOND, true),
        createTest(THIRD, false),
      ]),
    ).rejects.toThrow('a.test.ts and b.test.ts fail when')
  })

  it('compares the names as the report writes them', async () => {
    mockWholeRun([[['x', 'passed']], [], []])

    await expect(
      find([createTest(FIRST, true, { name: ` > x${LOST}` })]),
    ).rejects.toThrow('b.test.ts fails when')
  })
})
