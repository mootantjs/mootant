import { describe, expect, it } from 'vitest'

import { trackFailedImports } from '../../../../adapters/vitest/worker/track-failed-imports'

/**
 * Key under which Vitest gives the module runner the details of an error of a
 * plugin.
 */
const ROLLUP_ERROR_KEY = '__vitest_rollup_error__'

/**
 * Transport of a module runner as the test drives it.
 */
interface FakeTransport {
  /**
   * Calls a method of the server.
   */
  invoke(name: string, data: unknown[]): Promise<unknown>
}

/**
 * Creates the error Vitest gives the module runner when a plugin fails to
 * transform a module.
 *
 * @param id - Id of the module.
 * @returns The error, with the id in `__vitest_rollup_error__`.
 */
function createPluginError(id: string): Error {
  return Object.assign(new Error(`rejects ${id}`), {
    [ROLLUP_ERROR_KEY]: { plugin: 'reject', id },
  })
}

describe('trackFailedImports', () => {
  it('keeps the ids of the modules a plugin failed to transform, once per module runner', async () => {
    let calls: unknown[][] = []
    let transport: FakeTransport = {
      invoke(name, data) {
        calls.push([name, ...data])
        let [url] = data as [string]
        if (url === '/src/a.ts' || url === '/src/b.ts') {
          return Promise.reject(createPluginError(url))
        }
        if (url === '/src/missing.ts') {
          return Promise.reject(new Error('missing'))
        }
        return Promise.resolve({ id: url })
      },
    }
    let runner = { transport }
    let failed = trackFailedImports(runner)

    await expect(
      transport.invoke('fetchModule', ['/src/a.ts', '/test/a.test.ts']),
    ).rejects.toThrow('rejects /src/a.ts')
    await expect(
      transport.invoke('fetchModule', ['/src/missing.ts']),
    ).rejects.toThrow('missing')
    await expect(
      transport.invoke('fetchModule', ['/src/c.ts']),
    ).resolves.toStrictEqual({ id: '/src/c.ts' })
    let again = trackFailedImports(runner)
    await expect(
      transport.invoke('fetchModule', ['/src/b.ts']),
    ).rejects.toThrow('rejects /src/b.ts')

    expect(again).toBe(failed)
    expect([...failed]).toStrictEqual(['/src/a.ts', '/src/b.ts'])
    expect(calls).toStrictEqual([
      ['fetchModule', '/src/a.ts', '/test/a.test.ts'],
      ['fetchModule', '/src/missing.ts'],
      ['fetchModule', '/src/c.ts'],
      ['fetchModule', '/src/b.ts'],
    ])
  })

  it('keeps nothing without a module runner or a transport to wrap', () => {
    let runner = { transport: {} }

    expect([...trackFailedImports(undefined)]).toStrictEqual([])
    expect([...trackFailedImports(runner)]).toStrictEqual([])
    expect(runner).toStrictEqual({ transport: {} })
  })
})
