/* Cspell:words EFTYPE */

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { BunHelperRecord } from '../../../adapters/bun/types/bun-helper-record'
import type { BunSessionStart } from '../../../adapters/bun/types/bun-session-start'
import type { BunAnswer } from '../../../adapters/bun/types/bun-answer'

import { createTestProcessOutcome } from '../../helpers/create-test-process-outcome'
import { getChildPath } from '../../../adapters/bun/get-child-path'
import { askHelper } from '../../../adapters/bun/ask-helper'
import { askBun } from '../../../adapters/bun/ask-bun'

vi.mock(import('../../../adapters/bun/ask-bun'), () => ({
  askBun: vi.fn(),
}))

/**
 * First record of a Bun that mootant runs.
 */
const RUNTIME = {
  revision: '9749a871a',
  binary: '/opt/bun',
  version: '1.5.0',
  kind: 'runtime',
} as const

/**
 * Last record of a project without a config.
 */
const CONFIG = {
  kind: 'config',
  preloads: [],
  config: {},
  files: [],
} as const satisfies BunHelperRecord

/**
 * What a plain `bun test` names.
 */
const FLAGS = { preloads: [], config: null, before: [], after: [] }

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Asks the helper of `/bin/bun`, which leaves the given answer behind.
 *
 * @param records - Records of the answer.
 * @param fields - What else differs from a clean exit without output.
 * @returns What `askHelper` gives.
 */
function ask(
  records: BunHelperRecord[],
  fields: Partial<BunAnswer<BunHelperRecord>> = {},
): ReturnType<typeof askHelper> {
  vi.mocked(askBun).mockResolvedValue({
    ...createTestProcessOutcome(records),
    printed: '',
    ...fields,
  })
  return askHelper(createStart(), '/bin/bun', FLAGS)
}

/**
 * Makes what the start of a session has before it asks.
 *
 * @param signal - Signal of the context, if any.
 * @returns The start of a session in `/p`.
 */
function createStart(signal?: AbortSignal): BunSessionStart {
  return {
    context: {
      workDirectory: directory,
      concurrency: null,
      root: '/p',
      files: [],
      signal,
    },
    groups: new Set(),
    directory,
    env: {},
  }
}

describe('askHelper', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-helper-'))
  })

  afterEach(async () => {
    vi.mocked(askBun).mockReset()
    await rm(directory, { recursive: true, force: true })
  })

  it('asks with an empty config and without the env files of the project, whose own config may be missing', async () => {
    let start = createStart()
    vi.mocked(askBun).mockResolvedValue({
      ...createTestProcessOutcome([RUNTIME, CONFIG]),
      printed: '',
    })

    await expect(
      askHelper(start, '/bin/bun', { ...FLAGS, preloads: ['./a.ts'] }),
    ).resolves.toStrictEqual({ runtime: RUNTIME, config: CONFIG })

    let out = path.join(directory, 'helper.jsonl')
    let empty = path.join(directory, 'empty.toml')
    let [given, question] = vi.mocked(askBun).mock.calls[0]!

    expect(given).toBe(start)
    expect({ ...question, args: question.args.slice(0, -1) }).toStrictEqual({
      args: [
        '--no-install',
        '--no-env-file',
        `--config=${empty}`,
        getChildPath('helper'),
      ],
      bun: '/bin/bun',
      limit: 30_000,
      out,
    })
    expect(JSON.parse(question.args.at(-1)!)).toStrictEqual({
      config: path.resolve('/p', 'bunfig.toml'),
      modules: ['./a.ts'],
      optional: true,
      root: '/p',
      out,
    })
    await expect(readFile(empty, 'utf8')).resolves.toBe('')
  })

  it('asks with the flags of the command that change where Bun finds a module', async () => {
    vi.mocked(askBun).mockResolvedValue({
      ...createTestProcessOutcome([RUNTIME, CONFIG]),
      printed: '',
    })
    let before = ['--conditions=a', '--extension-order=.js', '--smol']
    let after = [
      '--conditions=b',
      '--main-fields=module',
      '--preserve-symlinks',
      '--preserve-symlinks-main',
      '--tsconfig-override=a.json',
      '--conditions-like',
      '--only',
    ]
    await askHelper(createStart(), '/bin/bun', { ...FLAGS, before, after })

    expect(vi.mocked(askBun).mock.calls[0]![1].args.slice(3, -2)).toStrictEqual(
      [...before.slice(0, 2), ...after.slice(0, 5)],
    )
  })

  it('asks for the config that the command names, which has to be there', async () => {
    vi.mocked(askBun).mockResolvedValue({
      ...createTestProcessOutcome([RUNTIME, CONFIG]),
      printed: '',
    })
    await askHelper(createStart(), '/bin/bun', {
      ...FLAGS,
      config: 'conf/bun.json',
    })

    expect(
      JSON.parse(vi.mocked(askBun).mock.calls[0]![1].args.at(-1)!),
    ).toMatchObject({
      config: path.resolve('/p', 'conf/bun.json'),
      optional: false,
    })
  })

  it.each(['1.4.99', '0.9.0'])(
    'refuses Bun %s, which only tells what it is',
    async version => {
      let error = new Error(
        `mootant runs Bun 1.5 or later, but /bin/bun is Bun ${version}; update the bun package if that file lies in node_modules, else Bun itself.`,
      )
      let runtime = { ...RUNTIME, version }

      await expect(ask([runtime], { code: 1 })).rejects.toThrow(error)
      await expect(
        ask([runtime, { message: 'no JSONC', kind: 'failed' }]),
      ).rejects.toThrow(error)
    },
  )

  it.each(['1.5.0-canary.1', '1.12.0', '2.0.0'])(
    'takes Bun %s',
    async version => {
      let runtime = { ...RUNTIME, version }

      await expect(ask([runtime, CONFIG])).resolves.toStrictEqual({
        config: CONFIG,
        runtime,
      })
    },
  )

  it('tells why the config cannot be read', async () => {
    await expect(
      ask([RUNTIME, { message: 'TOML Parse error', kind: 'failed' }]),
    ).rejects.toThrow(
      new Error(
        `mootant cannot read ${path.resolve('/p', 'bunfig.toml')}: TOML Parse error; run the test command itself to see what Bun says of it.`,
      ),
    )
  })

  it('knows the package whose install script did not run', async () => {
    await expect(
      ask([], {
        printed: "\nError: Bun's postinstall script was not run.\n\nmore\n",
        code: 1,
      }),
    ).rejects.toThrow(
      new Error(
        'The bun package behind /bin/bun has no binary, since its install script did not run; run npm rebuild bun, or allow that script and install again.',
      ),
    )
  })

  it.each<[string, BunHelperRecord[], Partial<BunAnswer<BunHelperRecord>>]>([
    ['shim: no version is set', [], { printed: '\nshim: no version is set\n' }],
    ['it ended without an answer', [RUNTIME], { printed: '\n' }],
    ['it was stopped after 30 s', [], { printed: 'started\n', hung: true }],
    [
      'it was stopped by SIGKILL',
      [RUNTIME],
      { signal: 'SIGKILL', printed: '', code: null },
    ],
    [
      'it was stopped by SIGTRAP: Bun v1.5.0 (9749a871a)',
      [],
      {
        printed: '=====\nBun v1.5.0 (9749a871a)\npanic(main thread)\n',
        signal: 'SIGTRAP',
        code: null,
      },
    ],
  ])(
    'gives %j as the reason of a missing answer',
    async (reason, records, fields) => {
      await expect(ask(records, fields)).rejects.toThrow(
        new Error(
          `/bin/bun did not start mootant's helper: ${reason}; run the test command itself to see more.`,
        ),
      )
    },
  )

  it('gives the reason of a binary that cannot start, or that of the interrupt', async () => {
    let error = new Error('spawn /bin/bun EACCES')
    vi.mocked(askBun).mockRejectedValue(error)

    await expect(askHelper(createStart(), '/bin/bun', FLAGS)).rejects.toThrow(
      new Error(
        "/bin/bun did not start mootant's helper: spawn /bin/bun EACCES; run the test command itself to see more.",
        { cause: error },
      ),
    )

    let reason = new Error('interrupted')

    await expect(
      askHelper(createStart(AbortSignal.abort(reason)), '/bin/bun', FLAGS),
    ).rejects.toBe(reason)
  })

  it.each([
    [
      'echo another script',
      'ENOEXEC',
      (bun: string) =>
        `${bun} did not start mootant's helper: spawn ENOEXEC; run the test command itself to see more.`,
    ],
    ...[
      [
        'echo "Error: Bun\'s postinstall script was not run." >&2\nexit 1\n',
        'ENOEXEC',
      ],
      ['', 'ENOEXEC'],
      ['', 'EFTYPE'],
      ['', 'UNKNOWN'],
    ].map(
      ([text = '', code = '']): [string, string, (bun: string) => string] => [
        text,
        code,
        bun =>
          `The bun package behind ${bun} has no binary, since its install script did not run; run npm rebuild bun, or allow that script and install again.`,
      ],
    ),
  ])(
    'tells what the file %j is, which the system refuses with %s',
    async (text, code, tell) => {
      let bun = path.join(directory, 'bun')
      await writeFile(bun, text)
      let cause = Object.assign(new Error(`spawn ${code}`), { code })
      vi.mocked(askBun).mockRejectedValue(cause)

      await expect(askHelper(createStart(), bun, FLAGS)).rejects.toThrow(
        new Error(tell(bun), { cause }),
      )
    },
  )
})
