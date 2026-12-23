import { markAsUncloneable } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'

import type { AdapterContext } from '../../../types/adapter/adapter-context'

import { bindOptions } from '../../../adapters/shared/bind-options'
import { isPlainData } from '../../../core/cache/is-plain-data'

/* Cspell:words uncloneable */

/**
 * Options of the adapters of the tests.
 */
interface Options {
  /**
   * Extra variables.
   */
  env?: Record<string, string>

  /**
   * Test files.
   */
  files?: string[]

  /**
   * An option that JSON cannot hold.
   */
  setup?: unknown
}

/**
 * Context of the sessions the tests start.
 */
let context = { root: '/p' } as AdapterContext

/**
 * What an adapter tells that cannot tell its settings.
 */
let untold = { options: undefined }

/**
 * Stands in for the function that starts the sessions of an adapter.
 *
 * @param given - What the adapter was started with.
 * @param options - What the factory got.
 * @returns A session that holds both.
 */
function startSession(
  given: AdapterContext,
  options: Options,
): Promise<{ given: AdapterContext; options: Options }> {
  return Promise.resolve({ options, given })
}

describe('bindOptions', () => {
  it('tells the options and starts sessions with them as they are at the call', async () => {
    let options: Options = { env: { MODE: 'a' }, files: ['b', 'a'] }
    let adapter = bindOptions(options, startSession)

    expect(adapter.getSessionSettings()).toStrictEqual({
      env: { MODE: 'a' },
      files: ['b', 'a'],
    })

    options.files!.push('c')

    expect(adapter.getSessionSettings()).toStrictEqual({
      files: ['b', 'a', 'c'],
      env: { MODE: 'a' },
    })
    await expect(adapter.start(context)).resolves.toStrictEqual({
      options: { files: ['b', 'a', 'c'], env: { MODE: 'a' } },
      given: context,
    })
  })

  it('takes an option set to undefined for one left out, as the adapters do', async () => {
    let options: Options = { env: undefined, files: ['a'] }
    let adapter = bindOptions(options, startSession)
    let session = await adapter.start(context)

    expect(adapter.getSessionSettings()).toStrictEqual({ files: ['a'] })
    expect(session.options).toStrictEqual({ files: ['a'] })
  })

  it('keeps a session apart from later changes of the options', async () => {
    let options: Options = { env: { MODE: 'a' }, files: ['a'] }
    let starting = bindOptions(options, startSession).start(context)
    options.env!['MODE'] = 'b'
    options.files!.push('b')
    let session = await starting

    expect(session.options).toStrictEqual({ env: { MODE: 'a' }, files: ['a'] })
  })

  it('keeps the options apart from what a wrapper makes of the settings it was told', async () => {
    let adapter = bindOptions({ env: { BUILD_ID: '1' } }, startSession)
    let settings = adapter.getSessionSettings() as Options
    delete settings.env!['BUILD_ID']
    let session = await adapter.start(context)

    expect(session.options).toStrictEqual({ env: { BUILD_ID: '1' } })
  })

  it('copies options that structuredClone refuses', async () => {
    let options: Options = { files: ['a'] }
    markAsUncloneable(options)
    let adapter = bindOptions(options, startSession)
    let session = await adapter.start(context)

    expect(session.options).toStrictEqual({ files: ['a'] })
    expect(adapter.getSessionSettings()).toStrictEqual({ files: ['a'] })
  })

  it.each<[string, Options]>([
    ['hold a function', { setup: () => 1, files: ['a'] }],
    [
      'have a getter',
      {
        get files() {
          return ['a']
        },
      },
    ],
  ])(
    'hands options that %s to the session as they are, and cannot tell them',
    async (_name, options) => {
      let adapter = bindOptions(options, startSession)
      let session = await adapter.start(context)

      expect(session.options).toBe(options)
      expect(adapter.getSessionSettings()).toStrictEqual(untold)
    },
  )

  it('leaves a wrapper without settings too when it cannot tell, whether that nests or spreads the answer', () => {
    let adapter = bindOptions({ setup: () => 1 }, startSession)
    let settings = adapter.getSessionSettings() as object

    expect(isPlainData({ inner: settings, port: 1 })).toBe(false)
    expect(isPlainData({ ...settings, port: 1 })).toBe(false)
  })

  it('cannot tell the settings of an adapter that took its members over with a start of its own', () => {
    let adapter = bindOptions({ files: ['a'] }, startSession)
    let { getSessionSettings } = adapter
    /**
     * Starts a session as a wrapper of the adapter would.
     *
     * @returns A promise of the session.
     */
    function start(): ReturnType<typeof startSession> {
      return adapter.start(context)
    }
    let inherited = Object.create(adapter, {
      start: { value: start },
    }) as typeof adapter

    expect({ ...adapter }.getSessionSettings()).toStrictEqual({ files: ['a'] })
    expect({ ...adapter, start }.getSessionSettings()).toStrictEqual(untold)
    expect(inherited.getSessionSettings()).toStrictEqual(untold)
    expect(getSessionSettings()).toStrictEqual(untold)

    adapter.start = start

    expect(adapter.getSessionSettings()).toStrictEqual(untold)
  })
})
