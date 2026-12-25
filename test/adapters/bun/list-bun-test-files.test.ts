import { realpath, mkdtemp, symlink, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { BunSessionStart } from '../../../adapters/bun/types/bun-session-start'
import type { BunRuntime } from '../../../adapters/bun/types/bun-runtime'
import type { BunAnswer } from '../../../adapters/bun/types/bun-answer'

import { createTestProcessOutcome } from '../../helpers/create-test-process-outcome'
import { listBunTestFiles } from '../../../adapters/bun/list-bun-test-files'
import { askBun } from '../../../adapters/bun/ask-bun'

vi.mock(import('../../../adapters/bun/ask-bun'), () => ({
  askBun: vi.fn(),
}))

/**
 * Escape character, which starts every ANSI sequence.
 */
const ESCAPE = '\u{1B}'

/**
 * Project root of the current test, empty.
 */
let root = ''

/**
 * Lists the test files of the root with a Bun that leaves the given answer
 * behind.
 *
 * @param files - Paths it writes.
 * @param fields - What else differs from a clean exit without output.
 * @param words - Paths and filters of the command.
 * @returns What `listBunTestFiles` gives.
 */
function list(
  files: string[],
  fields: Partial<BunAnswer<unknown>> = {},
  words: string[] = [],
): Promise<string[]> {
  vi.mocked(askBun).mockResolvedValue({
    ...createTestProcessOutcome(files.map(file => ({ file }))),
    printed: '',
    ...fields,
  })
  return listBunTestFiles(createStart(root), createRuntime(), {
    files: words,
    choice: [],
  })
}

/**
 * Makes what the session knows of the project's Bun.
 *
 * @returns Bun 1.5.0 as `/opt/bun`.
 */
function createRuntime(): BunRuntime {
  return {
    unitConfig: '/w/unit.json',
    listConfig: '/w/list.json',
    binary: '/opt/bun',
    version: '1.5.0',
    config: '/p/a',
    revision: 'a',
    macros: false,
    preloads: [],
    setup: [],
  }
}

/**
 * Makes what the start of a session has before it lists the files.
 *
 * @param project - Project root.
 * @returns The start of a session with `/w` for its files.
 */
function createStart(project: string): BunSessionStart {
  return {
    context: {
      workDirectory: '/w',
      concurrency: null,
      root: project,
      files: [],
    },
    groups: new Set(),
    directory: '/w',
    env: {},
  }
}

describe('listBunTestFiles', () => {
  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-list-')))
  })

  afterEach(async () => {
    vi.mocked(askBun).mockReset()
    await rm(root, { recursive: true, force: true })
  })

  it('asks Bun with the words of the command that choose test files, and gives each file once in its order', async () => {
    vi.mocked(askBun).mockResolvedValue({
      ...createTestProcessOutcome(
        ['/p/b.test.ts', '/p/a.test.ts', '/p/b.test.ts'].map(file => ({
          file,
        })),
      ),
      printed: '',
    })
    let start = createStart(root)

    await expect(
      listBunTestFiles(start, createRuntime(), {
        choice: ['--files-from=list.txt'],
        files: ['src', '--odd'],
      }),
    ).resolves.toStrictEqual(['/p/b.test.ts', '/p/a.test.ts'])

    let out = path.join('/w', 'files.jsonl')

    expect(askBun).toHaveBeenCalledExactlyOnceWith(start, {
      args: [
        'test',
        '--config=/w/list.json',
        '--files-from=list.txt',
        '--',
        'src',
        '--odd',
      ],
      env: { MOOTANT_LIST: out },
      bun: '/opt/bun',
      limit: 60_000,
      out,
    })
  })

  it('refuses a root whose path has a colon, also behind a link, where the lister would run the tests', async () => {
    let project = path.join(root, 'a:b')
    let link = path.join(root, 'link')
    await mkdir(project)
    await symlink(project, link)
    let choice = { choice: [], files: [] }
    let error = new Error(
      `Bun asks no plugin about files below ${project}, whose path has a colon, so mootant cannot run there; move the project.`,
    )

    await expect(
      listBunTestFiles(createStart(project), createRuntime(), choice),
    ).rejects.toThrow(error)
    await expect(
      listBunTestFiles(createStart(link), createRuntime(), choice),
    ).rejects.toThrow(error)
    expect(askBun).not.toHaveBeenCalled()
  })

  it('tells of a listing past its time limit', async () => {
    await expect(list(['/p/a.test.ts'], { hung: true })).rejects.toThrow(
      new Error(
        `bun test was stopped after 60 s before it listed the test files of ${root}; run the test command itself to see more.`,
      ),
    )
  })

  it.each<[string, Partial<BunAnswer<unknown>>]>([
    ['exited with code 1', { code: 1 }],
    ['was stopped by SIGTERM', { signal: 'SIGTERM', code: null }],
  ])(
    'passes on the first error that Bun prints, as one that %s',
    async (how, fields) => {
      await expect(
        list([], {
          printed: `bun test v1.5.0\n${ESCAPE}[31merror: ${ESCAPE}[0mno root\nerror: second\n`,
          ...fields,
        }),
      ).rejects.toThrow(
        new Error(
          `bun test ${how} before it listed the test files of ${root}: error: no root; run the test command itself to see more.`,
        ),
      )
    },
  )

  it('takes no list of a process that a signal stopped, whether it had begun or not', async () => {
    let end = { signal: 'SIGKILL', code: null } as const
    let error = new Error(
      `bun test was stopped by SIGKILL before it listed the test files of ${root}; run the test command itself to see more.`,
    )

    await expect(list(['/p/a.test.ts'], end)).rejects.toThrow(error)
    await expect(list([], end)).rejects.toThrow(error)
  })

  it.each([
    ['', ''],
    ['error: no such file\n', ': error: no such file'],
  ])(
    'takes no list that Bun ended with another code than 0, after the output %j',
    async (printed, cause) => {
      await expect(
        list(['/p/a.test.ts'], { code: 1, printed }),
      ).rejects.toThrow(
        new Error(
          `bun test exited with code 1 before it listed the test files of ${root}${cause}; run the test command itself to see more.`,
        ),
      )
    },
  )

  it.each([
    [[], ''],
    [['src', 'lib'], ' for src lib'],
  ])(
    'tells of a command with the words %j that finds none',
    async (words, text) => {
      await expect(
        list(
          [],
          {
            printed:
              'bun test v1.5.0\nerror: 0 test files matching **{.test}\n',
            code: 1,
          },
          words,
        ),
      ).rejects.toThrow(
        new Error(
          `bun test finds no test files in ${root}${text}; add a test, fix the test script or set the bun adapter's command option.`,
        ),
      )
    },
  )
})
