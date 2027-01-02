import type { BunApi } from 'bun'

import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import threads, * as imported from 'node:worker_threads'
import { syncBuiltinESMExports } from 'node:module'

import type { BunUnit } from '../../../../adapters/bun/types/bun-unit'

import { createEnvironmentProxy } from '../../../../adapters/shared/create-environment-proxy'
import { wrapSpawners } from '../../../../adapters/bun/preload/wrap-spawners'
import { createFakeBun } from '../../../helpers/create-fake-bun'

/**
 * Class of a worker that keeps what it was made with.
 */
class FakeWorker {
  /**
   * Arguments of the constructor.
   */
  public readonly given: unknown[]

  /**
   * Keeps the arguments.
   *
   * @param given - The arguments.
   */
  public constructor(...given: unknown[]) {
    this.given = given
  }
}

/**
 * Class of the workers of `node:worker_threads`, as Node made it.
 */
let original = threads.Worker

/**
 * Object `Bun` of the current test.
 */
let bun: BunApi

/**
 * Variables of the process of the current test.
 */
let variables: NodeJS.ProcessEnv

/**
 * Counts how often the tracking took all variables as read.
 */
let list = vi.fn<() => void>()

/**
 * Makes a worker of `node:worker_threads` by the named import.
 *
 * @param given - Arguments of its constructor.
 * @returns What its class got.
 */
function startNode(...given: unknown[]): unknown[] {
  let scope: object = imported
  let Node = Reflect.get(scope, 'Worker') as typeof FakeWorker
  let worker = new Node(...given)
  return worker.given
}

/**
 * Wraps what starts processes and workers in a unit.
 *
 * @param unit - What differs from an isolated unit.
 */
function wrap(unit: Partial<BunUnit> = {}): void {
  wrapSpawners(
    bun,
    {
      plan: '/w/plan.json',
      out: '/w/0.jsonl',
      recorder: null,
      ...unit,
    },
    variables,
  )
}

/**
 * Gives the class of the workers of the web.
 *
 * @returns The global class.
 */
function getWebWorker(): typeof FakeWorker {
  let scope: object = globalThis
  return Reflect.get(scope, 'Worker') as typeof FakeWorker
}

/**
 * Makes a worker of the web.
 *
 * @param given - Arguments of its constructor.
 * @returns What its class got.
 */
function startWeb(...given: unknown[]): unknown[] {
  let Web = getWebWorker()
  let worker = new Web(...given)
  return worker.given
}

describe('wrapSpawners', () => {
  beforeEach(() => {
    bun = createFakeBun()
    variables = { MODE: 'project' }
    vi.stubGlobal('Worker', FakeWorker)
    threads.Worker = FakeWorker as never
    list.mockReset()
    let tracked = createEnvironmentProxy(process.env, {
      record: name => {
        if (name === '*') {
          list()
        }
      },
      ignored: new Set(),
      byName: new Set(),
      listing: null,
    })
    vi.spyOn(process, 'env', 'get').mockReturnValue(
      tracked as NodeJS.ProcessEnv,
    )
  })

  afterEach(() => {
    threads.Worker = original
    syncBuiltinESMExports()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each(['spawn', 'spawnSync'] as const)(
    'gives a process that Bun.%s starts without variables those of the project, as they were at first',
    name => {
      wrap()
      variables['LATER'] = '1'
      let environment = { MODE: 'project' }

      expect([
        bun[name](['a', 'b']),
        bun[name](['a'], { cwd: '/p' }),
        bun[name](['a'], { env: undefined }),
        bun[name](['a'], { env: null }),
        bun[name]({ cmd: ['a'], cwd: '/p' }),
        bun[name]({ env: undefined, cmd: ['a'] }),
      ]).toStrictEqual([
        [['a', 'b'], { env: environment }],
        [['a'], { env: environment, cwd: '/p' }],
        [['a'], { env: environment }],
        [['a'], { env: environment }],
        [{ env: environment, cmd: ['a'], cwd: '/p' }, undefined],
        [{ env: environment, cmd: ['a'] }, undefined],
      ])
      expect(list).toHaveBeenCalledTimes(6)
    },
  )

  it('leaves the variables that a test gives a process or worker as they are', () => {
    wrap()
    let options = { env: { MODE: 'test' } }

    expect(bun.spawn(['a'], options)).toStrictEqual([['a'], options])
    expect(bun.spawnSync(options)).toStrictEqual([options, undefined])
    expect(startWeb('/p/a.ts', options)).toStrictEqual(['/p/a.ts', options])
    expect(startNode('/p/a.ts', options)).toStrictEqual(['/p/a.ts', options])
    expect(list).not.toHaveBeenCalled()
  })

  it('gives a worker of the web without options the variables of the project, but not one of Node, which takes them itself', () => {
    wrap()

    expect(startWeb('/p/a.ts')).toStrictEqual([
      '/p/a.ts',
      { env: { MODE: 'project' } },
    ])
    expect(startWeb('/p/a.ts', undefined)).toStrictEqual([
      '/p/a.ts',
      { env: { MODE: 'project' } },
    ])
    expect(startNode('/p/a.ts')).toStrictEqual(['/p/a.ts', undefined])
  })

  it.each<[string, unknown[]]>([
    ['without options', []],
    ['without variables', [{ name: 'w' }]],
    ['with undefined for its variables', [{ env: undefined }]],
    ['with null for its variables', [{ env: null }]],
    ['with the variables of the process', [{ env: threads.SHARE_ENV }]],
  ])(
    'counts every variable as read by a worker %s, which Bun gives all of them',
    (_what, given) => {
      wrap()
      startWeb('/p/a.ts', ...given)

      expect(list.mock.calls.length).toBeGreaterThan(0)

      list.mockClear()

      expect(startNode('/p/a.ts', ...given)[1]).toStrictEqual(given[0])
      expect(list.mock.calls.length).toBeGreaterThan(0)
    },
  )

  it('keeps the classes of the workers for instanceof and for classes made from them', () => {
    wrap()
    let Web = getWebWorker()
    class Own extends Web {}
    let own = new Own('/p/a.ts')

    expect(own).toBeInstanceOf(Own)
    expect(own).toBeInstanceOf(Web)
    expect(own).toBeInstanceOf(FakeWorker)
    expect(own.given).toStrictEqual(['/p/a.ts', { env: { MODE: 'project' } }])
    expect(Web.name).toBe('FakeWorker')
  })

  it('makes processes and workers of a dry run load the recorder first', () => {
    wrap({ recorder: '/m/record.js' })
    let environment = {
      MOOTANT_CHILD: '{"plan":"/w/plan.json","out":"/w/0.jsonl"}',
      BUN_INSPECT_PRELOAD: '/m/record.js',
      MODE: 'project',
    }

    expect(variables).toStrictEqual(environment)
    expect(bun.spawn(['a'])).toStrictEqual([['a'], { env: environment }])
    expect(
      [
        startWeb('/p/a.ts'),
        startWeb('/p/a.ts', { name: 'w' }),
        startWeb('/p/a.ts', { preload: './own.ts' }),
        startWeb('/p/a.ts', { preload: null }),
        startNode('/p/a.ts'),
        startNode('/p/a.ts', { preload: ['./a.ts', './b.ts'], workerData: 1 }),
      ].map(([, options]) => options),
    ).toStrictEqual([
      { preload: ['/m/record.js'], env: environment },
      { preload: ['/m/record.js'], name: 'w' },
      { preload: ['/m/record.js', './own.ts'] },
      { preload: ['/m/record.js'] },
      { preload: ['/m/record.js'] },
      { preload: ['/m/record.js', './a.ts', './b.ts'], workerData: 1 },
    ])
  })

  it('leaves the error of a worker without arguments to its class', () => {
    wrap({ recorder: '/m/record.js' })

    expect(startWeb()).toStrictEqual([])
    expect(startNode()).toStrictEqual([])
    expect(list).not.toHaveBeenCalled()
  })

  it('works on when a test replaces the functions it uses', () => {
    wrap()
    let keys = vi.spyOn(Object, 'keys').mockReturnValue([])
    let construct = vi.spyOn(Reflect, 'construct').mockReturnValue({})
    bun.spawn(['a'])
    let given = startWeb('/p/a.ts')
    let calls = [keys, construct].map(({ mock }) => mock.calls.length)
    vi.restoreAllMocks()

    expect(calls).toStrictEqual([0, 0])
    expect(given).toStrictEqual(['/p/a.ts', { env: { MODE: 'project' } }])
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('leaves the project a module that it has every process of Bun load', () => {
    variables['BUN_INSPECT_PRELOAD'] = './own.ts'
    wrap({ recorder: '/m/record.js' })

    expect(variables['BUN_INSPECT_PRELOAD']).toBe('./own.ts')
  })
})
