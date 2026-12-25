import { describe, expect, it, vi } from 'vitest'

import type { InputTracking } from '../../../../adapters/shared/types/input-tracking'
import type { MutantRuntime } from '../../../../types/adapter/mutant-runtime'
import type { BunTracker } from '../../../../adapters/bun/types/bun-tracker'
import type { BunRecord } from '../../../../adapters/bun/types/bun-record'
import type { BunSwitch } from '../../../../adapters/bun/types/bun-switch'

import { createBunEnding } from '../../../../adapters/bun/preload/create-bun-ending'
import { createTestRuntime } from '../../../helpers/create-test-runtime'

/**
 * Creates the ending of a unit whose code read one file and one variable, and
 * whose clock tells 50.
 *
 * @param options - What the parts of the unit hold.
 * @param options.runtime - Fields of the mutant runtime.
 * @param options.tracker - Fields of the tracker of the tests.
 * @returns The ending, the runtime, the records it writes, the function that
 *   takes the receiver of late reads and the one that lists past files.
 */
function setUp(
  options: {
    runtime?: Partial<MutantRuntime>
    tracker?: Partial<BunTracker>
  } = {},
): {
  listPast: ReturnType<typeof vi.fn<BunSwitch['listPast']>>
  follow: ReturnType<typeof vi.fn<InputTracking['follow']>>
  ending: ReturnType<typeof createBunEnding>
  runtime: MutantRuntime
  records: BunRecord[]
} {
  let records: BunRecord[] = []
  let runtime = createTestRuntime(options.runtime)
  let listPast = vi.fn<BunSwitch['listPast']>().mockReturnValue(['/p/past.ts'])
  let follow = vi.fn<InputTracking['follow']>().mockReturnValue({
    files: ['/p/read.txt'],
    environment: ['HOME'],
    modified: [],
    writes: true,
  })
  let ending = createBunEnding({
    tracker: {
      around: async () => {},
      concurrent: false,
      nodeTest: false,
      reach: () => {},
      opened: null,
      covers: null,
      hits: 0,
      ...options.tracker,
    },
    cache: {
      '/p/node_modules/a/addon.node': {},
      '/p/written.ts?fresh=0.5': {},
      '/p/a.ts?fresh=1': {},
      '/p/written.ts': {},
      '/p/a.ts': {},
    },
    writer: {
      write: record => {
        records.push(record)
      },
      defer: () => {},
      now: () => 50,
    },
    modules: {
      asked: new Set(['/p/a.ts?fresh=1', '/p/a.ts']),
      planned: () => false,
      listPast,
    },
    inputs: { owns: file => file === '/p/written.ts', follow },
    runtime,
  })
  return { listPast, records, runtime, follow, ending }
}

describe('createBunEnding', () => {
  it('writes the end once with what the unit read, loaded and evaluated', () => {
    let { listPast, records, ending } = setUp({
      tracker: {
        covers: new Set(['b', 'a']),
        concurrent: true,
        nodeTest: true,
        opened: 40,
        hits: 3,
      },
      runtime: { hits: 9 },
    })
    let before = ending.ended
    ending.end()
    ending.end()

    expect(before).toBe(false)
    expect(ending.ended).toBe(true)
    expect(listPast).toHaveBeenCalledExactlyOnceWith([
      '/p/node_modules/a/addon.node',
      '/p/written.ts?fresh=0.5',
      '/p/a.ts?fresh=1',
      '/p/written.ts',
      '/p/a.ts',
    ])
    expect(records).toStrictEqual([
      {
        required: ['/p/node_modules/a/addon.node'],
        files: ['/p/read.txt'],
        environment: ['HOME'],
        past: ['/p/past.ts'],
        covers: ['a', 'b'],
        concurrent: true,
        nodeTest: true,
        modified: [],
        writes: true,
        kind: 'end',
        opened: 40,
        ended: 50,
        total: 9,
        hits: 3,
      },
    ])
  })

  it('writes the end when a test replaces what it uses', () => {
    let { records, ending } = setUp()
    vi.spyOn(Object, 'keys').mockReturnValue([])
    ending.end()
    vi.restoreAllMocks()

    expect(records).toMatchObject([
      { required: ['/p/node_modules/a/addon.node'] },
    ])
  })

  it('tells what the last hooks read and evaluate', () => {
    let { records, runtime, ending, follow } = setUp({
      tracker: { covers: new Set(['a']) },
    })
    ending.end()
    records.length = 0
    let [[receive]] = follow.mock.calls as [Parameters<InputTracking['follow']>]
    receive({ files: ['/p/late.txt'], environment: [] })
    runtime.coverage!.add('a')
    runtime.coverage!.add('b')

    expect(records).toStrictEqual([
      {
        files: ['/p/late.txt'],
        environment: [],
        kind: 'late',
        covers: [],
        hits: 0,
      },
      { environment: [], kind: 'late', covers: [], files: [], hits: 1 },
      { environment: [], covers: ['b'], kind: 'late', files: [], hits: 2 },
    ])
  })

  it('tells no sites of an isolated unit', () => {
    let { records, runtime, ending } = setUp()
    ending.end()

    expect(records).toMatchObject([{ covers: null }])
    expect(runtime.coverage).toBeNull()
  })

  it('writes the end before the exit when the process ends early', () => {
    let { records, ending } = setUp({ runtime: { hits: 4 } })
    ending.exit()
    ending.exit()

    expect(records.map(({ kind }) => kind)).toStrictEqual([
      'end',
      'exit',
      'exit',
    ])
    expect(records.at(-1)).toStrictEqual({ kind: 'exit', hits: 4 })
  })
})
